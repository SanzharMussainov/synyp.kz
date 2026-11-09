-- Week revision decisions are recorded only by synyp_record_week_revision(). The function
-- recomputes every fact of the decision from the ledger under the relationship row lock:
-- the week in force, the earliest conducted lesson with an approved payment, both weekly
-- targets, everything already billed for the relationship, the complete set of source
-- events and the decision key. Callers supply only what an administrator chooses
-- (relationship, decision, reason) plus the key and billed amount they were shown, which
-- must match. The application role loses INSERT on both revision tables in
-- ops/postgres/runtime-grants.sql and receives EXECUTE on this function only.
--
-- The database cannot prove that the caller passed MFA: p_actor_id is checked to be an
-- active administrator with an enrolled second factor, nothing more. MFA stays on the
-- trusted HTTP path (requireUser). See docs/FINANCIAL_SQL_HARDENING_REPORT.md.

-- Existing decisions must be backed by the ledger before the new path is introduced.
DO $$ DECLARE bad text; BEGIN
 SELECT r."id" INTO bad FROM "CommissionWeekRevision" r
  WHERE NOT EXISTS (SELECT 1 FROM "CommissionWeekRevisionSource" s WHERE s."revisionId"=r."id")
     OR (r."decision"='APPROVED' AND NOT EXISTS (
          SELECT 1 FROM "CommissionWeekRevisionSource" s
          JOIN "TuitionEvent" e ON e."id"=s."eventId"
          JOIN "TuitionReview" v ON v."eventId"=e."id"
          JOIN "CommissionLesson" l ON l."id"=s."lessonId"
          WHERE s."revisionId"=r."id" AND s."window" IN ('PROPOSED','BOTH')
            AND e."kind"='PAYMENT' AND v."decision"='APPROVED'
            AND l."conducted" AND l."localDate"=r."proposedStart"))
  LIMIT 1;
 IF bad IS NOT NULL THEN
  RAISE EXCEPTION 'Week revision % is not backed by the ledger; review it before this migration', bad USING ERRCODE='23514';
 END IF;
END $$;

CREATE FUNCTION synyp_record_week_revision(
  p_relationship_id text,
  p_decision_key text,
  p_billed_before bigint,
  p_decision "FinanceDecision",
  p_reason text,
  p_actor_id text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
 rel public."ParentGroupRelationship"%ROWTYPE;
 in_force date; proposed date; last_sequence integer;
 previous_target bigint; proposed_target bigint; billed bigint;
 pending bigint; overrefunded bigint; sources text[]; computed_key text; revision_id text;
BEGIN
 IF NOT ((p_decision='APPROVED' AND p_reason='LATE_DECLARATION_VERIFIED')
      OR (p_decision='REJECTED' AND p_reason IN ('NOT_CONFIRMED','DECLARATION_ERROR'))) THEN
  RAISE EXCEPTION 'Week revision reason does not match the decision' USING ERRCODE='22023';
 END IF;
 -- Serialises decisions, declarations ("declare" locks the same row) and this calculation.
 SELECT * INTO rel FROM public."ParentGroupRelationship" WHERE "id"=p_relationship_id FOR UPDATE;
 IF NOT FOUND OR rel."tariff"<>'ONE_WEEK_LESSON_VALUE' OR rel."weekStart" IS NULL OR rel."agreedTimezone" IS NULL THEN
  RAISE EXCEPTION 'Week revision requires a fixed weekly commission' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" u JOIN public."AdminMfaCredential" m ON m."userId"=u."id"
   WHERE u."id"=p_actor_id AND u."role"='ADMIN' AND u."suspended"=false AND u."emailVerified"=true AND m."enabledAt" IS NOT NULL) THEN
  RAISE EXCEPTION 'Week revision requires an active administrator with enrolled MFA' USING ERRCODE='23514';
 END IF;
 -- One statement, one snapshot: every figure below comes from the same ledger state.
 WITH in_force_week AS (
   SELECT COALESCE((SELECT r."proposedStart" FROM public."CommissionWeekRevision" r
                     WHERE r."relationshipId"=rel."id" AND r."decision"='APPROVED'
                     ORDER BY r."sequence" DESC LIMIT 1), rel."weekStart") AS d,
          (SELECT COALESCE(max(r."sequence"),0) FROM public."CommissionWeekRevision" r
            WHERE r."relationshipId"=rel."id") AS last_sequence
 ), approved AS (
   SELECT e."id", e."kind", e."amountTiyn", l."id" AS lesson_id, l."localDate" AS d
   FROM public."TuitionEvent" e
   JOIN public."TuitionReview" v ON v."eventId"=e."id" AND v."decision"='APPROVED'
   JOIN public."CommissionLesson" l ON l."id"=e."lessonId" AND l."relationshipId"=e."relationshipId"
   WHERE e."relationshipId"=rel."id" AND l."conducted" AND e."kind" IN ('PAYMENT','REFUND')
 ), earliest AS (
   SELECT min(a.d) AS d FROM approved a WHERE a."kind"='PAYMENT'
 ), tagged AS (
   SELECT a.*, a.d BETWEEN w.d AND w.d+6 AS in_previous, a.d BETWEEN x.d AND x.d+6 AS in_proposed
   FROM approved a, in_force_week w, earliest x
 )
 SELECT w.d, x.d, w.last_sequence,
   (SELECT COALESCE(sum(CASE WHEN t."kind"='PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END),0) FROM tagged t WHERE t.in_previous),
   (SELECT COALESCE(sum(CASE WHEN t."kind"='PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END),0) FROM tagged t WHERE t.in_proposed),
   (SELECT array_agg(t."id"||'|'||t.lesson_id||'|'||CASE WHEN t.in_previous AND t.in_proposed THEN 'BOTH' WHEN t.in_previous THEN 'PREVIOUS' ELSE 'PROPOSED' END
                     ORDER BY t."id" COLLATE "C") FROM tagged t WHERE t.in_previous OR t.in_proposed),
   (SELECT count(*) FROM public."TuitionEvent" e WHERE e."relationshipId"=rel."id"
      AND NOT EXISTS (SELECT 1 FROM public."TuitionReview" v WHERE v."eventId"=e."id")),
   (SELECT count(*) FROM (SELECT a.lesson_id FROM approved a GROUP BY a.lesson_id
      HAVING sum(CASE WHEN a."kind"='REFUND' THEN a."amountTiyn" ELSE 0 END)
           > sum(CASE WHEN a."kind"='PAYMENT' THEN a."amountTiyn" ELSE 0 END)) o),
   (SELECT COALESCE(sum(f."amountTiyn"),0) FROM public."FinanceLine" f WHERE f."relationshipId"=rel."id")
   + (SELECT COALESCE(sum(c."amountTiyn"),0) FROM public."FinanceCompensation" c
       JOIN public."FinanceLine" f ON f."id"=c."lineId" WHERE f."relationshipId"=rel."id")
 INTO in_force, proposed, last_sequence, previous_target, proposed_target, sources, pending, overrefunded, billed
 FROM in_force_week w, earliest x;

 IF proposed IS NULL OR proposed >= in_force THEN
  RAISE EXCEPTION 'No conducted lesson with an approved payment before the week in force' USING ERRCODE='23514';
 END IF;
 IF pending > 0 THEN
  RAISE EXCEPTION 'Unreviewed declarations of the relationship' USING ERRCODE='23514';
 END IF;
 IF overrefunded > 0 THEN
  RAISE EXCEPTION 'Approved refunds exceed approved payments of a lesson' USING ERRCODE='23514';
 END IF;
 -- Same formula as calculation() in src/modules/finance/service.ts.
 computed_key := encode(sha256(convert_to(
   '["'||rel."id"||'","'||to_char(in_force,'YYYY-MM-DD')||'","'||to_char(proposed,'YYYY-MM-DD')||'",['
   ||COALESCE((SELECT string_agg('"'||split_part(s,'|',1)||':'||split_part(s,'|',3)||'"', ',' ORDER BY n)
               FROM unnest(sources) WITH ORDINALITY AS u(s, n)),'')
   ||']]', 'UTF8')), 'hex');
 IF p_decision_key IS DISTINCT FROM computed_key THEN
  RAISE EXCEPTION 'Week revision calculation changed' USING ERRCODE='40001';
 END IF;
 IF p_billed_before IS DISTINCT FROM billed THEN
  RAISE EXCEPTION 'Billed amount changed' USING ERRCODE='40001';
 END IF;
 IF EXISTS (SELECT 1 FROM public."CommissionWeekRevision" r WHERE r."decisionKey"=computed_key) THEN
  RAISE EXCEPTION 'Week revision already decided' USING ERRCODE='23505';
 END IF;

 revision_id := gen_random_uuid()::text;
 INSERT INTO public."CommissionWeekRevision"("id","relationshipId","sequence","decisionKey","basis",
   "previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn",
   "billedBeforeTiyn","decision","reason","actorId")
 VALUES (revision_id, rel."id", last_sequence+1, computed_key, 'EARLIER_APPROVED_LESSON',
   in_force, proposed, previous_target, proposed_target, proposed_target-previous_target,
   billed, p_decision, p_reason, p_actor_id);
 INSERT INTO public."CommissionWeekRevisionSource"("revisionId","eventId","lessonId","window")
 SELECT revision_id, split_part(s,'|',1), split_part(s,'|',2), split_part(s,'|',3) FROM unnest(sources) AS u(s);
 RETURN revision_id;
END $$;
REVOKE ALL ON FUNCTION synyp_record_week_revision(text,text,bigint,"FinanceDecision",text,text) FROM PUBLIC;
