-- Stage 2d of the financial security architecture (owner decision of 13 November 2026,
-- docs/FINANCE_WEEK_REVISION_BOUNDARY.md): decisions on moving the first commission
-- week leave the public application, with the same pattern as migrations 202611110001,
-- 202611130001 and 202611130002.
--
--  * The public application may only REQUEST a revision decision:
--    synyp_admin.request_week_revision() stores the request with a snapshot computed by
--    the database (both weeks, both targets, billed amount, next line, lessons).
--  * Only the trusted path may DECIDE: synyp_admin.confirm_week_revisions(), executable
--    by synyp_finance_admin, with a fresh TOTP step and the displayed hashes. It calls
--    the existing recomputing writer public.synyp_record_week_revision() unchanged and
--    checks that what was written equals what was displayed.
--  * synyp_runtime loses EXECUTE on synyp_record_week_revision()
--    (ops/postgres/runtime-grants.sql).
-- The commission rules are unchanged.

CREATE TABLE synyp_admin.week_revision_request (
  id text PRIMARY KEY,
  relationship_id text NOT NULL REFERENCES public."ParentGroupRelationship"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  teacher_id text NOT NULL,
  decision "FinanceDecision" NOT NULL,
  reason text NOT NULL,
  decision_key text NOT NULL CHECK (decision_key ~ '^[0-9a-f]{64}$'),
  billed_before bigint NOT NULL,
  snapshot jsonb NOT NULL,
  snapshot_hash text NOT NULL CHECK (snapshot_hash ~ '^[0-9a-f]{64}$'),
  requested_by text NOT NULL,
  requested_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'SUPERSEDED')),
  batch_id text,
  closed_at timestamptz(3),
  CHECK ((decision = 'APPROVED' AND reason = 'LATE_DECLARATION_VERIFIED')
      OR (decision = 'REJECTED' AND reason IN ('NOT_CONFIRMED', 'DECLARATION_ERROR'))),
  CHECK ((status = 'PENDING') = (closed_at IS NULL)),
  CHECK ((status = 'CONFIRMED') = (batch_id IS NOT NULL))
);
CREATE UNIQUE INDEX week_revision_request_one_pending ON synyp_admin.week_revision_request(relationship_id) WHERE status = 'PENDING';
CREATE INDEX week_revision_request_teacher ON synyp_admin.week_revision_request(teacher_id, status);
REVOKE ALL ON synyp_admin.week_revision_request FROM PUBLIC;

CREATE FUNCTION synyp_admin.week_revision_request_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' OR NEW.status = 'PENDING'
    OR (NEW.id, NEW.relationship_id, NEW.teacher_id, NEW.decision, NEW.reason, NEW.decision_key, NEW.billed_before, NEW.snapshot, NEW.snapshot_hash, NEW.requested_by, NEW.requested_at)
       IS DISTINCT FROM (OLD.id, OLD.relationship_id, OLD.teacher_id, OLD.decision, OLD.reason, OLD.decision_key, OLD.billed_before, OLD.snapshot, OLD.snapshot_hash, OLD.requested_by, OLD.requested_at) THEN
  RAISE EXCEPTION 'Week revision requests are closed once and never rewritten' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER week_revision_request_guard BEFORE UPDATE OR DELETE ON synyp_admin.week_revision_request
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.week_revision_request_guard();

-- The revision case of a relationship as the administrator must see it, computed with
-- the same rules as public.synyp_record_week_revision(): week in force, earliest
-- conducted lesson with an approved payment, both targets, billed amount, sources and
-- the decision key. Raises when there is nothing to decide.
CREATE FUNCTION synyp_admin.week_revision_snapshot(p_relationship_id text, p_decision "FinanceDecision", p_reason text) RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE rel public."ParentGroupRelationship"%ROWTYPE;
 v_in_force date; v_proposed date; v_last integer; v_previous_target bigint; v_proposed_target bigint; v_billed bigint;
 v_pending bigint; v_overrefunded bigint; v_sources text[]; v_lessons jsonb; v_key text; v_teacher text; v_teacher_name text;
BEGIN
 SELECT * INTO rel FROM public."ParentGroupRelationship" WHERE "id" = p_relationship_id;
 IF NOT FOUND OR rel."tariff" <> 'ONE_WEEK_LESSON_VALUE' OR rel."weekStart" IS NULL OR rel."agreedTimezone" IS NULL THEN
  RAISE EXCEPTION 'Week revision requires a fixed weekly commission' USING ERRCODE = '23514';
 END IF;
 WITH in_force_week AS (
   SELECT COALESCE((SELECT r."proposedStart" FROM public."CommissionWeekRevision" r
                     WHERE r."relationshipId" = rel."id" AND r."decision" = 'APPROVED'
                     ORDER BY r."sequence" DESC LIMIT 1), rel."weekStart") AS d,
          (SELECT COALESCE(max(r."sequence"), 0) FROM public."CommissionWeekRevision" r
            WHERE r."relationshipId" = rel."id") AS last_sequence
 ), approved AS (
   SELECT e."id", e."kind", e."amountTiyn", l."id" AS lesson_id, l."localDate" AS d
   FROM public."TuitionEvent" e
   JOIN public."TuitionReview" v ON v."eventId" = e."id" AND v."decision" = 'APPROVED'
   JOIN public."CommissionLesson" l ON l."id" = e."lessonId" AND l."relationshipId" = e."relationshipId"
   WHERE e."relationshipId" = rel."id" AND l."conducted" AND e."kind" IN ('PAYMENT', 'REFUND')
 ), earliest AS (
   SELECT min(a.d) AS d FROM approved a WHERE a."kind" = 'PAYMENT'
 ), tagged AS (
   SELECT a.*, a.d BETWEEN w.d AND w.d + 6 AS in_previous, a.d BETWEEN x.d AND x.d + 6 AS in_proposed
   FROM approved a, in_force_week w, earliest x
 )
 SELECT w.d, x.d, w.last_sequence,
   (SELECT COALESCE(sum(CASE WHEN t."kind" = 'PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END), 0) FROM tagged t WHERE t.in_previous),
   (SELECT COALESCE(sum(CASE WHEN t."kind" = 'PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END), 0) FROM tagged t WHERE t.in_proposed),
   (SELECT array_agg(t."id" || '|' || t.lesson_id || '|' || CASE WHEN t.in_previous AND t.in_proposed THEN 'BOTH' WHEN t.in_previous THEN 'PREVIOUS' ELSE 'PROPOSED' END
                     ORDER BY t."id" COLLATE "C") FROM tagged t WHERE t.in_previous OR t.in_proposed),
   (SELECT jsonb_agg(jsonb_build_object('date', to_char(g.d, 'YYYY-MM-DD'), 'netTiyn', g.net::text,
                                        'previousWeek', g.in_previous, 'proposedWeek', g.in_proposed) ORDER BY g.d, g.lesson_id)
      FROM (SELECT t.lesson_id, t.d, bool_or(t.in_previous) AS in_previous, bool_or(t.in_proposed) AS in_proposed,
                   sum(CASE WHEN t."kind" = 'PAYMENT' THEN t."amountTiyn" ELSE -t."amountTiyn" END) AS net
            FROM tagged t WHERE t.in_previous OR t.in_proposed GROUP BY t.lesson_id, t.d) g),
   (SELECT count(*) FROM public."TuitionEvent" e WHERE e."relationshipId" = rel."id"
      AND NOT EXISTS (SELECT 1 FROM public."TuitionReview" v WHERE v."eventId" = e."id")),
   (SELECT count(*) FROM (SELECT a.lesson_id FROM approved a GROUP BY a.lesson_id
      HAVING sum(CASE WHEN a."kind" = 'REFUND' THEN a."amountTiyn" ELSE 0 END)
           > sum(CASE WHEN a."kind" = 'PAYMENT' THEN a."amountTiyn" ELSE 0 END)) o),
   (SELECT COALESCE(sum(f."amountTiyn"), 0) FROM public."FinanceLine" f WHERE f."relationshipId" = rel."id")
   + (SELECT COALESCE(sum(c."amountTiyn"), 0) FROM public."FinanceCompensation" c
       JOIN public."FinanceLine" f ON f."id" = c."lineId" WHERE f."relationshipId" = rel."id")
 INTO v_in_force, v_proposed, v_last, v_previous_target, v_proposed_target, v_sources, v_lessons, v_pending, v_overrefunded, v_billed
 FROM in_force_week w, earliest x;

 IF v_proposed IS NULL OR v_proposed >= v_in_force THEN
  RAISE EXCEPTION 'No conducted lesson with an approved payment before the week in force' USING ERRCODE = '23514';
 END IF;
 IF v_pending > 0 THEN
  RAISE EXCEPTION 'Unreviewed declarations of the relationship' USING ERRCODE = '23514';
 END IF;
 IF v_overrefunded > 0 THEN
  RAISE EXCEPTION 'Approved refunds exceed approved payments of a lesson' USING ERRCODE = '23514';
 END IF;
 v_key := encode(sha256(convert_to(
   '["' || rel."id" || '","' || to_char(v_in_force, 'YYYY-MM-DD') || '","' || to_char(v_proposed, 'YYYY-MM-DD') || '",['
   || COALESCE((SELECT string_agg('"' || split_part(s, '|', 1) || ':' || split_part(s, '|', 3) || '"', ',' ORDER BY n)
                FROM unnest(v_sources) WITH ORDINALITY AS u(s, n)), '')
   || ']]', 'UTF8')), 'hex');
 IF EXISTS (SELECT 1 FROM public."CommissionWeekRevision" r WHERE r."decisionKey" = v_key) THEN
  RAISE EXCEPTION 'Week revision already decided' USING ERRCODE = '23505';
 END IF;
 SELECT g."teacherId", u."name" INTO v_teacher, v_teacher_name FROM public."Group" g
  JOIN public."User" u ON u."id" = g."teacherId" WHERE g."id" = rel."groupId";
 RETURN jsonb_build_object(
  'kind', 'WEEK_REVISION',
  'relationshipId', rel."id",
  'teacherId', v_teacher,
  'teacherName', v_teacher_name,
  'sequence', v_last + 1,
  'previousStart', to_char(v_in_force, 'YYYY-MM-DD'),
  'previousEnd', to_char(v_in_force + 6, 'YYYY-MM-DD'),
  'proposedStart', to_char(v_proposed, 'YYYY-MM-DD'),
  'proposedEnd', to_char(v_proposed + 6, 'YYYY-MM-DD'),
  'previousTargetTiyn', v_previous_target::text,
  'proposedTargetTiyn', v_proposed_target::text,
  'differenceTiyn', (v_proposed_target - v_previous_target)::text,
  'billedBeforeTiyn', v_billed::text,
  'nextLineTiyn', CASE WHEN p_decision = 'APPROVED' THEN (v_proposed_target - v_billed)::text ELSE '0' END,
  'lessons', COALESCE(v_lessons, '[]'::jsonb),
  'sourceCount', COALESCE(cardinality(v_sources), 0),
  'decisionKey', v_key,
  'decision', p_decision::text,
  'reason', p_reason
 );
END $$;

-- Public application: record what an administrator asked for. The key and billed amount
-- the panel showed must equal the database's own calculation. Idempotent for the same
-- decision on the same snapshot; a different decision supersedes the pending one.
CREATE FUNCTION synyp_admin.request_week_revision(p_relationship_id text, p_decision_key text, p_billed_before bigint,
  p_decision "FinanceDecision", p_reason text, p_requested_by text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_snap jsonb; v_hash text; v_existing synyp_admin.week_revision_request%ROWTYPE; v_id text; v_teacher text;
BEGIN
 IF NOT ((p_decision = 'APPROVED' AND p_reason = 'LATE_DECLARATION_VERIFIED')
      OR (p_decision = 'REJECTED' AND p_reason IN ('NOT_CONFIRMED', 'DECLARATION_ERROR'))) THEN
  RAISE EXCEPTION 'Week revision reason does not match the decision' USING ERRCODE = '22023';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_requested_by AND "role" = 'ADMIN' AND NOT "suspended") THEN
  RAISE EXCEPTION 'Week revision requests come from administrators' USING ERRCODE = '42501';
 END IF;
 SELECT g."teacherId" INTO v_teacher FROM public."ParentGroupRelationship" r
  JOIN public."Group" g ON g."id" = r."groupId" WHERE r."id" = p_relationship_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || COALESCE(v_teacher, ''), 0));
 v_snap := synyp_admin.week_revision_snapshot(p_relationship_id, p_decision, p_reason);
 IF p_decision_key IS DISTINCT FROM v_snap->>'decisionKey' THEN
  RAISE EXCEPTION 'Week revision calculation changed' USING ERRCODE = '40001';
 END IF;
 IF p_billed_before IS DISTINCT FROM (v_snap->>'billedBeforeTiyn')::bigint THEN
  RAISE EXCEPTION 'Billed amount changed' USING ERRCODE = '40001';
 END IF;
 v_hash := encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex');
 SELECT * INTO v_existing FROM synyp_admin.week_revision_request WHERE relationship_id = p_relationship_id AND status = 'PENDING' FOR UPDATE;
 IF FOUND THEN
  IF v_existing.snapshot_hash = v_hash THEN RETURN v_existing.id; END IF;
  UPDATE synyp_admin.week_revision_request SET status = 'SUPERSEDED', closed_at = clock_timestamp() WHERE id = v_existing.id;
 END IF;
 v_id := gen_random_uuid()::text;
 INSERT INTO synyp_admin.week_revision_request(id, relationship_id, teacher_id, decision, reason, decision_key, billed_before, snapshot, snapshot_hash, requested_by)
 VALUES (v_id, p_relationship_id, v_teacher, p_decision, p_reason, p_decision_key, p_billed_before, v_snap, v_hash, p_requested_by);
 RETURN v_id;
END $$;

-- Public application: which relationships of a teacher wait for a confirmed revision.
CREATE FUNCTION synyp_admin.pending_week_revision_events(p_teacher_id text)
RETURNS TABLE (relationship_id text, decision "FinanceDecision", decision_key text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.relationship_id, q.decision, q.decision_key, q.requested_at FROM synyp_admin.week_revision_request q
      WHERE q.teacher_id = p_teacher_id AND q.status = 'PENDING' $$;

-- Trusted path: pending requests with the exact canonical text that is hashed.
CREATE FUNCTION synyp_admin.pending_week_revision_requests()
RETURNS TABLE (request_id text, snapshot_text text, snapshot_hash text, requested_by_email text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.id, q.snapshot::text, q.snapshot_hash, u."email", q.requested_at
      FROM synyp_admin.week_revision_request q LEFT JOIN public."User" u ON u."id" = q.requested_by
      WHERE q.status = 'PENDING'
      ORDER BY q.teacher_id, q.relationship_id, q.id $$;

-- Trusted path: decide a batch of week revisions. Returns the batch id, DENIED or LOCKED.
CREATE FUNCTION synyp_admin.confirm_week_revisions(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE mfa record; q synyp_admin.week_revision_request%ROWTYPE; item record; w public."CommissionWeekRevision"%ROWTYPE;
 v_teacher text; v_batch text; v_snap jsonb; v_revision text; v_count integer := 0;
BEGIN
 SELECT * INTO mfa FROM synyp_admin.consume_finance_totp(p_actor_email, p_code);
 IF mfa.status <> 'OK' THEN RETURN mfa.status; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'A batch holds 1 to 100 requests' USING ERRCODE = '22023';
 END IF;
 FOR v_teacher IN SELECT DISTINCT q2.teacher_id FROM jsonb_array_elements(p_items) AS i(v)
   JOIN synyp_admin.week_revision_request q2 ON q2.id = i.v->>'requestId' ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || v_teacher, 0));
 END LOOP;
 v_batch := gen_random_uuid()::text;
 FOR item IN SELECT i.v->>'requestId' AS request_id, i.v->>'snapshotHash' AS shown_hash
   FROM jsonb_array_elements(p_items) AS i(v)
   LEFT JOIN synyp_admin.week_revision_request q2 ON q2.id = i.v->>'requestId'
   ORDER BY q2.teacher_id, q2.relationship_id, q2.id LOOP
  SELECT * INTO q FROM synyp_admin.week_revision_request WHERE id = item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status <> 'PENDING' THEN
   RAISE EXCEPTION 'Week revision request % is not pending', item.request_id USING ERRCODE = '40001';
  END IF;
  IF item.shown_hash IS DISTINCT FROM q.snapshot_hash THEN
   RAISE EXCEPTION 'Week revision request % was shown with another snapshot', q.id USING ERRCODE = '40001';
  END IF;
  BEGIN
   v_snap := synyp_admin.week_revision_snapshot(q.relationship_id, q.decision, q.reason);
  EXCEPTION WHEN check_violation OR unique_violation THEN
   RAISE EXCEPTION 'Week revision of % changed after the request', q.relationship_id USING ERRCODE = '40001';
  END;
  IF encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex') <> q.snapshot_hash THEN
   RAISE EXCEPTION 'Week revision of % changed after the request', q.relationship_id USING ERRCODE = '40001';
  END IF;
  -- The existing writer recomputes everything again under the relationship row lock.
  v_revision := public.synyp_record_week_revision(q.relationship_id, q.decision_key, q.billed_before, q.decision, q.reason, mfa.actor_id);
  SELECT * INTO w FROM public."CommissionWeekRevision" WHERE "id" = v_revision;
  IF to_char(w."previousStart", 'YYYY-MM-DD') <> v_snap->>'previousStart' OR to_char(w."proposedStart", 'YYYY-MM-DD') <> v_snap->>'proposedStart'
     OR w."previousTargetTiyn"::text <> v_snap->>'previousTargetTiyn' OR w."proposedTargetTiyn"::text <> v_snap->>'proposedTargetTiyn'
     OR w."billedBeforeTiyn"::text <> v_snap->>'billedBeforeTiyn' OR w."sequence" <> (v_snap->>'sequence')::integer THEN
   RAISE EXCEPTION 'Recorded week revision differs from the displayed snapshot' USING ERRCODE = 'XX000';
  END IF;
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, mfa.actor_id,
    'finance.week.revision-' || lower(q.decision::text) || '.' || (v_snap->>'previousStart') || '.' || (v_snap->>'proposedStart'), q.relationship_id);
  UPDATE synyp_admin.week_revision_request SET status = 'CONFIRMED', closed_at = clock_timestamp(), batch_id = v_batch WHERE id = q.id;
  v_count := v_count + 1;
 END LOOP;
 INSERT INTO synyp_admin.review_batch(id, actor_id, totp_step, items, kind)
 VALUES (v_batch, mfa.actor_id, mfa.step, p_items, 'WEEK_REVISION');
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.week.revision-batch.' || v_count, v_batch);
 RETURN v_batch;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;
