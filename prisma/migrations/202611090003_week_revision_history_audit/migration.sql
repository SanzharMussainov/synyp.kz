-- Strict audit of recorded week revisions (owner decision of 9 November 2026, stage 3 of
-- docs/ADMIN_PRIVILEGE_HARDENING_REPORT.md). Migration 202611090001 only checked that an
-- approved decision has some approved payment on its proposed date; HISTORICAL-PROBE
-- showed that a decision anchored on a real but not the earliest lesson passed. This
-- replays every decision against the ledger AS OF ITS createdAt, with the same rules as
-- synyp_record_week_revision(): week in force, earliest approved conducted payment, no
-- pending declarations, both targets, billed amount, complete sources, decision key, and
-- approvals by administrator accounts. Any violation stops the migration for review.
--
-- Limits: the ledger rows themselves may have been forged before migration 202611090001
-- (an approval inserted with a real administrator id is indistinguishable here), and
-- timestamps were writable by the application role. See the report.

CREATE FUNCTION synyp_admin.week_revision_violations()
RETURNS TABLE (revision_id text, problem text)
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
 r public."CommissionWeekRevision"%ROWTYPE; rel public."ParentGroupRelationship"%ROWTYPE;
 in_force date; earliest date; previous_target bigint; proposed_target bigint; billed bigint;
 pending bigint; overrefunded bigint; non_admin bigint; expected text[]; actual text[]; key text;
BEGIN
 FOR r IN SELECT * FROM public."CommissionWeekRevision" ORDER BY "relationshipId", "sequence" LOOP
  SELECT * INTO rel FROM public."ParentGroupRelationship" WHERE "id" = r."relationshipId";
  in_force := COALESCE((SELECT p."proposedStart" FROM public."CommissionWeekRevision" p
                         WHERE p."relationshipId" = r."relationshipId" AND p."decision" = 'APPROVED'
                           AND p."sequence" < r."sequence" ORDER BY p."sequence" DESC LIMIT 1), rel."weekStart");
  WITH approved AS (
    SELECT e."id", e."kind", e."amountTiyn", l."id" AS lesson_id, l."localDate" AS d, v."actorId" AS approver
    FROM public."TuitionEvent" e
    JOIN public."TuitionReview" v ON v."eventId" = e."id" AND v."decision" = 'APPROVED' AND v."createdAt" <= r."createdAt"
    JOIN public."CommissionLesson" l ON l."id" = e."lessonId" AND l."relationshipId" = e."relationshipId"
    WHERE e."relationshipId" = r."relationshipId" AND l."conducted" AND e."kind" IN ('PAYMENT', 'REFUND')
      AND e."createdAt" <= r."createdAt"
  ), tagged AS (
    SELECT a.*, a.d BETWEEN in_force AND in_force + 6 AS in_previous,
           a.d BETWEEN r."proposedStart" AND r."proposedStart" + 6 AS in_proposed
    FROM approved a
  )
  SELECT (SELECT min(a.d) FROM approved a WHERE a."kind" = 'PAYMENT'),
    (SELECT COALESCE(sum(CASE WHEN t."kind" = 'PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END), 0) FROM tagged t WHERE t.in_previous),
    (SELECT COALESCE(sum(CASE WHEN t."kind" = 'PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END), 0) FROM tagged t WHERE t.in_proposed),
    (SELECT array_agg(t."id" || '|' || t.lesson_id || '|' || CASE WHEN t.in_previous AND t.in_proposed THEN 'BOTH'
                       WHEN t.in_previous THEN 'PREVIOUS' ELSE 'PROPOSED' END ORDER BY t."id" COLLATE "C")
       FROM tagged t WHERE t.in_previous OR t.in_proposed),
    (SELECT count(*) FROM tagged t WHERE (t.in_previous OR t.in_proposed)
       AND NOT EXISTS (SELECT 1 FROM public."User" u WHERE u."id" = t.approver AND u."role" = 'ADMIN')),
    (SELECT count(*) FROM (SELECT a.lesson_id FROM approved a GROUP BY a.lesson_id
       HAVING sum(CASE WHEN a."kind" = 'REFUND' THEN a."amountTiyn" ELSE 0 END)
            > sum(CASE WHEN a."kind" = 'PAYMENT' THEN a."amountTiyn" ELSE 0 END)) o)
  INTO earliest, previous_target, proposed_target, expected, non_admin, overrefunded;

  pending := (SELECT count(*) FROM public."TuitionEvent" e
              WHERE e."relationshipId" = r."relationshipId" AND e."createdAt" <= r."createdAt"
                AND NOT EXISTS (SELECT 1 FROM public."TuitionReview" v WHERE v."eventId" = e."id" AND v."createdAt" <= r."createdAt"));
  billed := (SELECT COALESCE(sum(f."amountTiyn"), 0) FROM public."FinanceLine" f
              JOIN public."FinanceStatement" s ON s."id" = f."statementId"
              WHERE f."relationshipId" = r."relationshipId" AND s."createdAt" <= r."createdAt")
          + (SELECT COALESCE(sum(c."amountTiyn"), 0) FROM public."FinanceCompensation" c
              JOIN public."FinanceLine" f ON f."id" = c."lineId"
              JOIN public."FinanceStatementAction" x ON x."id" = c."actionId"
              WHERE f."relationshipId" = r."relationshipId" AND x."createdAt" <= r."createdAt");
  actual := (SELECT array_agg(s."eventId" || '|' || s."lessonId" || '|' || s."window" ORDER BY s."eventId" COLLATE "C")
             FROM public."CommissionWeekRevisionSource" s WHERE s."revisionId" = r."id");
  key := encode(sha256(convert_to(
    '["' || r."relationshipId" || '","' || to_char(in_force, 'YYYY-MM-DD') || '","' || to_char(r."proposedStart", 'YYYY-MM-DD') || '",['
    || COALESCE((SELECT string_agg('"' || split_part(x, '|', 1) || ':' || split_part(x, '|', 3) || '"', ',' ORDER BY n)
                 FROM unnest(expected) WITH ORDINALITY AS u(x, n)), '') || ']]', 'UTF8')), 'hex');

  revision_id := r."id";
  IF r."previousStart" IS DISTINCT FROM in_force THEN problem := 'PREVIOUS_START'; RETURN NEXT; END IF;
  IF earliest IS NULL OR earliest IS DISTINCT FROM r."proposedStart" OR r."proposedStart" >= in_force THEN
   problem := 'NOT_EARLIEST_APPROVED_LESSON'; RETURN NEXT;
  END IF;
  IF pending > 0 THEN problem := 'PENDING_DECLARATIONS'; RETURN NEXT; END IF;
  IF overrefunded > 0 THEN problem := 'REFUNDS_EXCEED_PAYMENTS'; RETURN NEXT; END IF;
  IF r."previousTargetTiyn" <> previous_target OR r."proposedTargetTiyn" <> proposed_target THEN
   problem := 'TARGETS'; RETURN NEXT;
  END IF;
  IF r."billedBeforeTiyn" <> billed THEN problem := 'BILLED_BEFORE'; RETURN NEXT; END IF;
  IF actual IS DISTINCT FROM expected THEN problem := 'SOURCES'; RETURN NEXT; END IF;
  IF r."decisionKey" IS DISTINCT FROM key THEN problem := 'DECISION_KEY'; RETURN NEXT; END IF;
  IF non_admin > 0 THEN problem := 'APPROVER_NOT_ADMIN'; RETURN NEXT; END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION synyp_admin.week_revision_violations() FROM PUBLIC;

DO $$ DECLARE bad record; BEGIN
 SELECT * INTO bad FROM synyp_admin.week_revision_violations() LIMIT 1;
 IF FOUND THEN
  RAISE EXCEPTION 'Week revision % fails the ledger replay (%); review it before this migration', bad.revision_id, bad.problem
   USING ERRCODE = '23514';
 END IF;
END $$;
