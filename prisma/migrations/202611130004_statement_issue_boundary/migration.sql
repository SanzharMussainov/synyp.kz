-- Stage 2e of the financial security architecture (owner decision of 13 November 2026,
-- variant 1, docs/FINANCE_STATEMENT_ISSUE_BOUNDARY.md): issuing a statement leaves the
-- public application. It was the last administrative financial write of synyp_runtime.
--
--  * The public application may only REQUEST an issue: synyp_admin.request_statement_issue()
--    stores the teacher, the billing month and the total and line count the panel showed.
--  * The trusted tool (scripts/finance-admin.ts, role synyp_finance_admin) computes the
--    lines with the project's own calculation() and hands them to
--    synyp_admin.prepare_statement_issue(). The database checks EVERY line against its
--    own calculation from the ledger (synyp_admin.statement_line_expectation) and only
--    then stores the snapshot and its hash.
--  * synyp_admin.confirm_statement_issues() takes a fresh TOTP step and the displayed
--    hashes, repeats the whole check under the teacher lock and writes the statement,
--    its lines and sources, the first-week anchor, the credit of a negative statement
--    and the settlement.
--  * Guard triggers refuse direct writes of "FinanceStatement", "FinanceLine",
--    "FinanceLineSource", statement-backed "FinanceCredit" and of
--    "ParentGroupRelationship"."weekStart" by anyone but the owner; synyp_runtime also
--    loses the INSERT privileges (ops/postgres/runtime-grants.sql).
-- The commission rules are unchanged.

CREATE TABLE synyp_admin.statement_issue_request (
  id text PRIMARY KEY,
  teacher_id text NOT NULL REFERENCES public."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  billing_month text NOT NULL CHECK (billing_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  expected_total bigint NOT NULL,
  expected_lines integer NOT NULL CHECK (expected_lines BETWEEN 1 AND 500),
  snapshot jsonb,
  snapshot_hash text CHECK (snapshot_hash ~ '^[0-9a-f]{64}$'),
  prepared_at timestamptz(3),
  requested_by text NOT NULL,
  requested_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'SUPERSEDED')),
  batch_id text,
  statement_id text,
  closed_at timestamptz(3),
  CHECK ((snapshot IS NULL) = (snapshot_hash IS NULL) AND (snapshot IS NULL) = (prepared_at IS NULL)),
  CHECK ((status = 'PENDING') = (closed_at IS NULL)),
  CHECK ((status = 'CONFIRMED') = (batch_id IS NOT NULL)),
  CHECK ((status = 'CONFIRMED') = (statement_id IS NOT NULL)),
  CHECK (status <> 'CONFIRMED' OR snapshot IS NOT NULL)
);
CREATE UNIQUE INDEX statement_issue_request_one_pending ON synyp_admin.statement_issue_request(teacher_id) WHERE status = 'PENDING';
CREATE INDEX statement_issue_request_teacher ON synyp_admin.statement_issue_request(teacher_id, status);
REVOKE ALL ON synyp_admin.statement_issue_request FROM PUBLIC;

-- While a request is pending only its prepared snapshot may be replaced; it is closed
-- once, together with the snapshot it was closed with.
CREATE FUNCTION synyp_admin.statement_issue_request_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING'
    OR (NEW.id, NEW.teacher_id, NEW.billing_month, NEW.expected_total, NEW.expected_lines, NEW.requested_by, NEW.requested_at)
       IS DISTINCT FROM (OLD.id, OLD.teacher_id, OLD.billing_month, OLD.expected_total, OLD.expected_lines, OLD.requested_by, OLD.requested_at)
    OR (NEW.status <> 'PENDING' AND (NEW.snapshot, NEW.snapshot_hash, NEW.prepared_at) IS DISTINCT FROM (OLD.snapshot, OLD.snapshot_hash, OLD.prepared_at)) THEN
  RAISE EXCEPTION 'Statement issue requests are closed once and never rewritten' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER statement_issue_request_guard BEFORE UPDATE OR DELETE ON synyp_admin.statement_issue_request
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.statement_issue_request_guard();

-- Statements, their lines and calculation sources are written only by the owner
-- (confirm_statement_issues).
CREATE FUNCTION synyp_admin.statement_issue_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'Statements are issued only by a confirmed administrator decision' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER statement_issue_guard BEFORE INSERT ON public."FinanceStatement"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.statement_issue_guard();
CREATE TRIGGER statement_issue_guard BEFORE INSERT ON public."FinanceLine"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.statement_issue_guard();
CREATE TRIGGER statement_issue_guard BEFORE INSERT ON public."FinanceLineSource"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.statement_issue_guard();

-- The credit of a negative statement: owner only. With migrations 202611130001 and
-- 202611130002 every kind of credit is now written by the trusted path.
CREATE FUNCTION synyp_admin.credit_statement_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."statementId" IS NOT NULL AND NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'Statement credits are written only by a confirmed administrator decision' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_statement_guard BEFORE INSERT ON public."FinanceCredit"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.credit_statement_guard();

-- The start of the first commission week is fixed by the first issued weekly line, so
-- it is written only together with that line.
CREATE FUNCTION synyp_admin.week_start_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."weekStart" IS DISTINCT FROM OLD."weekStart" AND NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'The commission week is fixed only by an issued statement' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER week_start_guard BEFORE UPDATE ON public."ParentGroupRelationship"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.week_start_guard();

-- The database's own calculation of ONE statement line from the ledger, with the rules
-- of src/modules/finance (calculation.ts, weekly-calculation.ts, statement-calculation.ts):
--  * ONE_WEEK_LESSON_VALUE: week in force = latest approved revision, else the fixed
--    weekStart, else the earliest conducted lesson with an approved payment; the week
--    must be over in the agreed timezone; target = approved payments minus approved
--    refunds of conducted lessons of that week; billed = everything billed for the
--    relationship;
--  * LEGACY_THREE_MONTH_PERCENT: net of the service month, its position among the months
--    with a positive net, the agreed rate for the first N such months; billed = lines
--    and cancellations of that month.
-- Raises 40001 when no such line can be issued now.
CREATE FUNCTION synyp_admin.statement_line_expectation(p_teacher_id text, p_relationship_id text, p_service_month text) RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE rel public."ParentGroupRelationship"%ROWTYPE;
 v_anchor date; v_net bigint; v_target bigint; v_previous bigint; v_position integer; v_rate integer; v_limit integer;
 v_sources jsonb; v_bad bigint;
BEGIN
 SELECT r.* INTO rel FROM public."ParentGroupRelationship" r JOIN public."Group" g ON g."id" = r."groupId"
  WHERE r."id" = p_relationship_id AND g."teacherId" = p_teacher_id;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'Relationship % does not belong to the teacher', p_relationship_id USING ERRCODE = '40001';
 END IF;
 IF rel."tariff" = 'ONE_WEEK_LESSON_VALUE' THEN
  IF rel."agreedTimezone" IS NULL THEN
   RAISE EXCEPTION 'Relationship % has no agreed weekly terms', rel."id" USING ERRCODE = '40001';
  END IF;
  SELECT count(*) INTO v_bad FROM (
    SELECT e."lessonId" FROM public."TuitionEvent" e
    JOIN public."TuitionReview" v ON v."eventId" = e."id" AND v."decision" = 'APPROVED'
    WHERE e."relationshipId" = rel."id" AND e."lessonId" IS NOT NULL AND e."kind" IN ('PAYMENT', 'REFUND')
    GROUP BY e."lessonId"
    HAVING sum(CASE WHEN e."kind" = 'REFUND' THEN e."amountTiyn" ELSE 0 END)
         > sum(CASE WHEN e."kind" = 'PAYMENT' THEN e."amountTiyn" ELSE 0 END)) o;
  IF v_bad > 0 THEN
   RAISE EXCEPTION 'Approved refunds exceed approved payments of a lesson' USING ERRCODE = '40001';
  END IF;
  v_anchor := COALESCE(
   (SELECT r."proposedStart" FROM public."CommissionWeekRevision" r
     WHERE r."relationshipId" = rel."id" AND r."decision" = 'APPROVED' ORDER BY r."sequence" DESC LIMIT 1),
   rel."weekStart",
   (SELECT min(l."localDate") FROM public."CommissionLesson" l
     WHERE l."relationshipId" = rel."id" AND l."conducted" AND EXISTS (
       SELECT 1 FROM public."TuitionEvent" e
       JOIN public."TuitionReview" v ON v."eventId" = e."id" AND v."decision" = 'APPROVED'
       WHERE e."lessonId" = l."id" AND e."kind" = 'PAYMENT')));
  IF v_anchor IS NULL THEN
   RAISE EXCEPTION 'Relationship % has no commission week yet', rel."id" USING ERRCODE = '40001';
  END IF;
  IF NOT (v_anchor + 6 < (now() AT TIME ZONE rel."agreedTimezone")::date) THEN
   RAISE EXCEPTION 'The commission week of % is not over', rel."id" USING ERRCODE = '40001';
  END IF;
  IF p_service_month IS DISTINCT FROM to_char(v_anchor, 'YYYY-MM') THEN
   RAISE EXCEPTION 'The commission week of % belongs to another month', rel."id" USING ERRCODE = '40001';
  END IF;
  SELECT COALESCE(sum(CASE WHEN e."kind" = 'PAYMENT' THEN e."amountTiyn" ELSE -e."amountTiyn" END), 0) INTO v_net
  FROM public."TuitionEvent" e
  JOIN public."TuitionReview" v ON v."eventId" = e."id" AND v."decision" = 'APPROVED'
  JOIN public."CommissionLesson" l ON l."id" = e."lessonId"
  WHERE e."relationshipId" = rel."id" AND e."kind" IN ('PAYMENT', 'REFUND')
    AND l."conducted" AND l."localDate" BETWEEN v_anchor AND v_anchor + 6;
  SELECT COALESCE(jsonb_agg(e."id" ORDER BY e."id" COLLATE "C"), '[]'::jsonb) INTO v_sources
  FROM public."TuitionEvent" e
  JOIN public."TuitionReview" v ON v."eventId" = e."id" AND v."decision" = 'APPROVED'
  JOIN public."CommissionLesson" l ON l."id" = e."lessonId"
  WHERE e."relationshipId" = rel."id" AND e."kind" <> 'REVERSAL'
    AND l."localDate" BETWEEN v_anchor AND v_anchor + 6;
  v_target := v_net; v_rate := 0; v_limit := 1; v_position := NULL;
  v_previous := (SELECT COALESCE(sum(f."amountTiyn"), 0) FROM public."FinanceLine" f WHERE f."relationshipId" = rel."id")
   + (SELECT COALESCE(sum(c."amountTiyn"), 0) FROM public."FinanceCompensation" c
       JOIN public."FinanceLine" f ON f."id" = c."lineId" WHERE f."relationshipId" = rel."id");
 ELSE
  IF rel."commissionRateBps" IS NULL OR rel."qualifyingMonthLimit" IS NULL THEN
   RAISE EXCEPTION 'Relationship % has no commission terms', rel."id" USING ERRCODE = '40001';
  END IF;
  v_rate := rel."commissionRateBps"; v_limit := rel."qualifyingMonthLimit";
  WITH signed AS (
    SELECT e."serviceMonth" AS m,
      CASE WHEN e."kind" = 'PAYMENT' THEN e."amountTiyn" WHEN e."kind" = 'REFUND' THEN -e."amountTiyn"
           WHEN o."kind" = 'PAYMENT' THEN -e."amountTiyn" ELSE e."amountTiyn" END AS v
    FROM public."TuitionEvent" e LEFT JOIN public."TuitionEvent" o ON o."id" = e."originalId"
    WHERE e."relationshipId" = rel."id"
  ), months AS (
    SELECT s.m, sum(s.v)::bigint AS net FROM signed s GROUP BY s.m
  ), ranked AS (
    SELECT k.m, k.net, count(*) FILTER (WHERE k.net > 0) OVER (ORDER BY k.m COLLATE "C") AS positive_so_far FROM months k
  )
  SELECT (SELECT count(*) FROM months k WHERE k.net < 0),
         (SELECT r.net FROM ranked r WHERE r.m = p_service_month),
         (SELECT CASE WHEN r.net > 0 THEN r.positive_so_far::integer END FROM ranked r WHERE r.m = p_service_month)
  INTO v_bad, v_net, v_position;
  IF v_bad > 0 THEN
   RAISE EXCEPTION 'Refunds exceed payments of a month' USING ERRCODE = '40001';
  END IF;
  IF v_net IS NULL THEN
   RAISE EXCEPTION 'Relationship % has no declarations for %', rel."id", p_service_month USING ERRCODE = '40001';
  END IF;
  v_target := CASE WHEN v_position IS NOT NULL AND v_position <= v_limit THEN (v_net * v_rate + 5000) / 10000 ELSE 0 END;
  SELECT COALESCE(jsonb_agg(e."id" ORDER BY e."id" COLLATE "C"), '[]'::jsonb) INTO v_sources
  FROM public."TuitionEvent" e WHERE e."relationshipId" = rel."id";
  v_previous := (SELECT COALESCE(sum(f."amountTiyn"), 0) FROM public."FinanceLine" f
                  WHERE f."relationshipId" = rel."id" AND f."serviceMonth" = p_service_month)
   + (SELECT COALESCE(sum(c."amountTiyn"), 0) FROM public."FinanceCompensation" c
       JOIN public."FinanceLine" f ON f."id" = c."lineId"
      WHERE f."relationshipId" = rel."id" AND f."serviceMonth" = p_service_month);
 END IF;
 RETURN jsonb_build_object(
  'relationshipId', rel."id",
  'serviceMonth', p_service_month,
  'tariff', rel."tariff"::text,
  'netTiyn', v_net::text,
  'targetTiyn', v_target::text,
  'previousTiyn', v_previous::text,
  'amountTiyn', (v_target - v_previous)::text,
  'rateBps', v_rate,
  'monthLimit', v_limit,
  'qualifyingPosition', v_position,
  'weekStart', to_char(v_anchor, 'YYYY-MM-DD'),
  'eventIds', v_sources
 );
END $$;

-- Is this snapshot exactly what may be issued for the request now? Raises 40001 if not.
CREATE FUNCTION synyp_admin.statement_issue_check(p_request_id text, p_teacher_id text, p_billing_month text,
  p_expected_total bigint, p_expected_lines integer, p_snapshot jsonb) RETURNS void
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE line jsonb; v_expected jsonb; v_total bigint := 0; v_count integer := 0;
BEGIN
 IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
    OR (SELECT array_agg(k ORDER BY k COLLATE "C") FROM jsonb_object_keys(p_snapshot) AS k)
       IS DISTINCT FROM ARRAY['billingMonth', 'kind', 'lines', 'requestId', 'teacherId', 'totalTiyn']
    OR p_snapshot->>'kind' IS DISTINCT FROM 'STATEMENT_ISSUE'
    OR p_snapshot->>'requestId' IS DISTINCT FROM p_request_id
    OR p_snapshot->>'teacherId' IS DISTINCT FROM p_teacher_id
    OR p_snapshot->>'billingMonth' IS DISTINCT FROM p_billing_month
    OR jsonb_typeof(p_snapshot->'totalTiyn') IS DISTINCT FROM 'string'
    OR p_snapshot->>'totalTiyn' !~ '^-?[0-9]{1,18}$'
    OR jsonb_typeof(p_snapshot->'lines') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_snapshot->'lines') NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'Statement snapshot does not describe request %', p_request_id USING ERRCODE = '40001';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_teacher_id AND "role" = 'TEACHER') THEN
  RAISE EXCEPTION 'Statements are issued to teachers' USING ERRCODE = '40001';
 END IF;
 IF EXISTS (SELECT 1 FROM public."FinanceStatement" s
             WHERE s."teacherId" = p_teacher_id AND s."billingMonth" COLLATE "C" >= p_billing_month COLLATE "C") THEN
  RAISE EXCEPTION 'One statement a month; corrections are issued in a later month' USING ERRCODE = '40001';
 END IF;
 IF EXISTS (SELECT 1 FROM public."TuitionEvent" e WHERE e."teacherId" = p_teacher_id
             AND NOT EXISTS (SELECT 1 FROM public."TuitionReview" v WHERE v."eventId" = e."id")) THEN
  RAISE EXCEPTION 'Unreviewed declarations of the teacher' USING ERRCODE = '40001';
 END IF;
 IF (SELECT count(DISTINCT (l.v->>'relationshipId', l.v->>'serviceMonth')) FROM jsonb_array_elements(p_snapshot->'lines') AS l(v))
    <> jsonb_array_length(p_snapshot->'lines') THEN
  RAISE EXCEPTION 'Statement snapshot repeats a line' USING ERRCODE = '40001';
 END IF;
 FOR line IN SELECT l.v FROM jsonb_array_elements(p_snapshot->'lines') WITH ORDINALITY AS l(v, n) ORDER BY l.n LOOP
  v_expected := synyp_admin.statement_line_expectation(p_teacher_id, line->>'relationshipId', line->>'serviceMonth');
  IF line IS DISTINCT FROM v_expected THEN
   RAISE EXCEPTION 'Statement line % % differs from the ledger', line->>'relationshipId', line->>'serviceMonth' USING ERRCODE = '40001';
  END IF;
  IF (v_expected->>'amountTiyn')::bigint = 0 THEN
   RAISE EXCEPTION 'Statement line % % changes nothing', line->>'relationshipId', line->>'serviceMonth' USING ERRCODE = '40001';
  END IF;
  v_total := v_total + (v_expected->>'amountTiyn')::bigint;
  v_count := v_count + 1;
 END LOOP;
 IF v_total <> (p_snapshot->>'totalTiyn')::bigint THEN
  RAISE EXCEPTION 'Statement total differs from its lines' USING ERRCODE = '40001';
 END IF;
 IF v_total <> p_expected_total OR v_count <> p_expected_lines THEN
  RAISE EXCEPTION 'The calculation changed after the request; request the statement again' USING ERRCODE = '40001';
 END IF;
END $$;

-- Public application: record that an administrator asked for a statement. Idempotent
-- for the same month and figures; anything else supersedes the pending request.
CREATE FUNCTION synyp_admin.request_statement_issue(p_teacher_id text, p_billing_month text, p_expected_total bigint,
  p_expected_lines integer, p_requested_by text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_existing synyp_admin.statement_issue_request%ROWTYPE; v_id text;
BEGIN
 IF p_billing_month IS NULL OR p_billing_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    OR p_expected_total IS NULL OR p_expected_lines IS NULL OR p_expected_lines NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'Statement request is incomplete' USING ERRCODE = '22023';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_requested_by AND "role" = 'ADMIN' AND NOT "suspended") THEN
  RAISE EXCEPTION 'Statement requests come from administrators' USING ERRCODE = '42501';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_teacher_id AND "role" = 'TEACHER') THEN
  RAISE EXCEPTION 'Statements are issued to teachers' USING ERRCODE = '23514';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || p_teacher_id, 0));
 IF EXISTS (SELECT 1 FROM public."FinanceStatement" s
             WHERE s."teacherId" = p_teacher_id AND s."billingMonth" COLLATE "C" >= p_billing_month COLLATE "C") THEN
  RAISE EXCEPTION 'One statement a month; corrections are issued in a later month' USING ERRCODE = '23514';
 END IF;
 IF EXISTS (SELECT 1 FROM public."TuitionEvent" e WHERE e."teacherId" = p_teacher_id
             AND NOT EXISTS (SELECT 1 FROM public."TuitionReview" v WHERE v."eventId" = e."id")) THEN
  RAISE EXCEPTION 'Unreviewed declarations of the teacher' USING ERRCODE = '23514';
 END IF;
 SELECT * INTO v_existing FROM synyp_admin.statement_issue_request WHERE teacher_id = p_teacher_id AND status = 'PENDING' FOR UPDATE;
 IF FOUND THEN
  IF v_existing.billing_month = p_billing_month AND v_existing.expected_total = p_expected_total
     AND v_existing.expected_lines = p_expected_lines THEN
   RETURN v_existing.id;
  END IF;
  UPDATE synyp_admin.statement_issue_request SET status = 'SUPERSEDED', closed_at = clock_timestamp() WHERE id = v_existing.id;
 END IF;
 v_id := gen_random_uuid()::text;
 INSERT INTO synyp_admin.statement_issue_request(id, teacher_id, billing_month, expected_total, expected_lines, requested_by)
 VALUES (v_id, p_teacher_id, p_billing_month, p_expected_total, p_expected_lines, p_requested_by);
 RETURN v_id;
END $$;

-- Public application: the statement of a teacher that waits for confirmation.
CREATE FUNCTION synyp_admin.pending_statement_issue_events(p_teacher_id text)
RETURNS TABLE (billing_month text, expected_total bigint, expected_lines integer, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.billing_month, q.expected_total, q.expected_lines, q.requested_at FROM synyp_admin.statement_issue_request q
      WHERE q.teacher_id = p_teacher_id AND q.status = 'PENDING' $$;

-- Trusted path: pending requests; a prepared one carries the exact canonical text that
-- is hashed. The labels (parent names per relationship) are for display only.
CREATE FUNCTION synyp_admin.pending_statement_issue_requests()
RETURNS TABLE (request_id text, teacher_id text, teacher_name text, billing_month text, expected_total bigint,
  expected_lines integer, snapshot_text text, snapshot_hash text, labels jsonb, requested_by_email text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.id, q.teacher_id, t."name", q.billing_month, q.expected_total, q.expected_lines, q.snapshot::text, q.snapshot_hash,
        COALESCE((SELECT jsonb_object_agg(r."id", p."name") FROM public."ParentGroupRelationship" r
                   JOIN public."Group" g ON g."id" = r."groupId" JOIN public."User" p ON p."id" = r."parentId"
                  WHERE g."teacherId" = q.teacher_id), '{}'::jsonb),
        u."email", q.requested_at
      FROM synyp_admin.statement_issue_request q
      JOIN public."User" t ON t."id" = q.teacher_id
      LEFT JOIN public."User" u ON u."id" = q.requested_by
      WHERE q.status = 'PENDING'
      ORDER BY q.teacher_id, q.id $$;

-- Trusted path, before the TOTP code: store the lines the tool calculated, but only if
-- every one of them equals the database's own calculation. Returns the snapshot hash.
CREATE FUNCTION synyp_admin.prepare_statement_issue(p_request_id text, p_snapshot jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE q synyp_admin.statement_issue_request%ROWTYPE; v_teacher text; v_hash text;
BEGIN
 SELECT r.teacher_id INTO v_teacher FROM synyp_admin.statement_issue_request r WHERE r.id = p_request_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || COALESCE(v_teacher, ''), 0));
 SELECT * INTO q FROM synyp_admin.statement_issue_request WHERE id = p_request_id FOR UPDATE;
 IF NOT FOUND OR q.status <> 'PENDING' THEN
  RAISE EXCEPTION 'Statement issue request % is not pending', p_request_id USING ERRCODE = '40001';
 END IF;
 PERFORM synyp_admin.statement_issue_check(q.id, q.teacher_id, q.billing_month, q.expected_total, q.expected_lines, p_snapshot);
 v_hash := encode(sha256(convert_to(p_snapshot::text, 'UTF8')), 'hex');
 UPDATE synyp_admin.statement_issue_request SET snapshot = p_snapshot, snapshot_hash = v_hash, prepared_at = clock_timestamp() WHERE id = q.id;
 RETURN v_hash;
END $$;

-- Trusted path: issue a batch of statements. Returns the batch id, DENIED or LOCKED.
CREATE FUNCTION synyp_admin.confirm_statement_issues(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE mfa record; q synyp_admin.statement_issue_request%ROWTYPE; item record; line jsonb;
 v_teacher text; v_batch text; v_statement text; v_line text; v_total bigint; v_count integer := 0;
BEGIN
 SELECT * INTO mfa FROM synyp_admin.consume_finance_totp(p_actor_email, p_code);
 IF mfa.status <> 'OK' THEN RETURN mfa.status; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'A batch holds 1 to 100 requests' USING ERRCODE = '22023';
 END IF;
 FOR v_teacher IN SELECT DISTINCT q2.teacher_id FROM jsonb_array_elements(p_items) AS i(v)
   JOIN synyp_admin.statement_issue_request q2 ON q2.id = i.v->>'requestId' ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || v_teacher, 0));
 END LOOP;
 v_batch := gen_random_uuid()::text;
 FOR item IN SELECT i.v->>'requestId' AS request_id, i.v->>'snapshotHash' AS shown_hash
   FROM jsonb_array_elements(p_items) AS i(v)
   LEFT JOIN synyp_admin.statement_issue_request q2 ON q2.id = i.v->>'requestId'
   ORDER BY q2.teacher_id, q2.id LOOP
  SELECT * INTO q FROM synyp_admin.statement_issue_request WHERE id = item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status <> 'PENDING' THEN
   RAISE EXCEPTION 'Statement issue request % is not pending', item.request_id USING ERRCODE = '40001';
  END IF;
  IF q.snapshot_hash IS NULL OR item.shown_hash IS DISTINCT FROM q.snapshot_hash THEN
   RAISE EXCEPTION 'Statement issue request % was shown with another snapshot', q.id USING ERRCODE = '40001';
  END IF;
  -- Everything again, now under the teacher lock: nothing may have changed since display.
  PERFORM synyp_admin.statement_issue_check(q.id, q.teacher_id, q.billing_month, q.expected_total, q.expected_lines, q.snapshot);
  v_total := (q.snapshot->>'totalTiyn')::bigint;
  v_statement := gen_random_uuid()::text;
  INSERT INTO public."FinanceStatement"("id", "teacherId", "billingMonth", "amountTiyn", "issuedBy")
  VALUES (v_statement, q.teacher_id, q.billing_month, v_total, mfa.actor_id);
  FOR line IN SELECT l.v FROM jsonb_array_elements(q.snapshot->'lines') WITH ORDINALITY AS l(v, n) ORDER BY l.n LOOP
   v_line := gen_random_uuid()::text;
   INSERT INTO public."FinanceLine"("id", "statementId", "relationshipId", "serviceMonth", "netTiyn", "targetTiyn", "previousTiyn",
     "amountTiyn", "tariff", "rateBps", "monthLimit", "qualifyingPosition")
   VALUES (v_line, v_statement, line->>'relationshipId', line->>'serviceMonth', (line->>'netTiyn')::bigint, (line->>'targetTiyn')::bigint,
     (line->>'previousTiyn')::bigint, (line->>'amountTiyn')::bigint, (line->>'tariff')::public."CommissionTariff",
     (line->>'rateBps')::integer, (line->>'monthLimit')::integer, (line->>'qualifyingPosition')::integer);
   INSERT INTO public."FinanceLineSource"("lineId", "eventId")
   SELECT v_line, s.id FROM jsonb_array_elements_text(line->'eventIds') AS s(id);
   -- The first issued weekly line fixes the start of the commission week.
   IF line->>'tariff' = 'ONE_WEEK_LESSON_VALUE' THEN
    UPDATE public."ParentGroupRelationship" SET "weekStart" = (line->>'weekStart')::date
     WHERE "id" = line->>'relationshipId' AND "weekStart" IS NULL;
    IF FOUND THEN
     INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
     VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.week.start-fixed.' || (line->>'weekStart'), line->>'relationshipId');
    END IF;
   END IF;
  END LOOP;
  IF v_total < 0 THEN
   INSERT INTO public."FinanceCredit"("id", "teacherId", "statementId", "amountTiyn")
   VALUES (gen_random_uuid()::text, q.teacher_id, v_statement, -v_total);
  END IF;
  PERFORM synyp_admin.settle_credits(q.teacher_id);
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.statement.issued.' || q.billing_month, v_statement);
  UPDATE synyp_admin.statement_issue_request
   SET status = 'CONFIRMED', closed_at = clock_timestamp(), batch_id = v_batch, statement_id = v_statement WHERE id = q.id;
  v_count := v_count + 1;
 END LOOP;
 INSERT INTO synyp_admin.review_batch(id, actor_id, totp_step, items, kind)
 VALUES (v_batch, mfa.actor_id, mfa.step, p_items, 'STATEMENT_ISSUE');
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.statement.issue-batch.' || v_count, v_batch);
 RETURN v_batch;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;
