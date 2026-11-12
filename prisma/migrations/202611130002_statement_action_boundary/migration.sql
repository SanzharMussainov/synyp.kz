-- Stage 2c of the financial security architecture (owner decision of 13 November 2026,
-- docs/FINANCE_STATEMENT_ACTION_BOUNDARY.md): cancelling a statement and closing a
-- dispute leave the public application, with the same pattern as migrations
-- 202611110001 (declarations) and 202611130001 (bank receipts).
--
--  * A teacher still opens a dispute through the public application (DISPUTE).
--  * The public application may only REQUEST RESOLVE or CANCEL:
--    synyp_admin.request_statement_action() stores the request with a snapshot computed
--    by the database (amounts to compensate, credits to reverse, paid amount to return).
--  * Only the trusted path may DECIDE: synyp_admin.confirm_statement_actions(),
--    executable by synyp_finance_admin, with a fresh TOTP step and the displayed hashes.
--  * synyp_runtime loses INSERT on "FinanceCompensation" and "FinanceCreditReversal";
--    a RESOLVE or CANCEL action and a credit backed by an action may be written only by
--    the owner (i.e. by confirm_statement_actions()).
-- The commission rules are unchanged: the rows written are the same as before.

CREATE TABLE synyp_admin.statement_action_request (
  id text PRIMARY KEY,
  statement_id text NOT NULL REFERENCES public."FinanceStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  teacher_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('RESOLVE', 'CANCEL')),
  reason text NOT NULL,
  snapshot jsonb NOT NULL,
  snapshot_hash text NOT NULL CHECK (snapshot_hash ~ '^[0-9a-f]{64}$'),
  requested_by text NOT NULL,
  requested_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'SUPERSEDED')),
  batch_id text,
  closed_at timestamptz(3),
  CHECK ((kind = 'RESOLVE' AND reason = 'REVIEW_COMPLETED')
      OR (kind = 'CANCEL' AND reason IN ('DUPLICATE_STATEMENT', 'WRONG_PERIOD'))),
  CHECK ((status = 'PENDING') = (closed_at IS NULL)),
  CHECK ((status = 'CONFIRMED') = (batch_id IS NOT NULL))
);
CREATE UNIQUE INDEX statement_action_request_one_pending ON synyp_admin.statement_action_request(statement_id) WHERE status = 'PENDING';
CREATE INDEX statement_action_request_teacher ON synyp_admin.statement_action_request(teacher_id, status);
REVOKE ALL ON synyp_admin.statement_action_request FROM PUBLIC;

-- Batch kinds of this and the planned stages.
ALTER TABLE synyp_admin.review_batch DROP CONSTRAINT review_batch_kind_check;
ALTER TABLE synyp_admin.review_batch ADD CONSTRAINT review_batch_kind_check
  CHECK (kind IN ('DECLARATION_REVIEW', 'TRANSFER_REVIEW', 'STATEMENT_ACTION', 'WEEK_REVISION', 'STATEMENT_ISSUE'));

CREATE FUNCTION synyp_admin.statement_action_request_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' OR NEW.status = 'PENDING'
    OR (NEW.id, NEW.statement_id, NEW.teacher_id, NEW.kind, NEW.reason, NEW.snapshot, NEW.snapshot_hash, NEW.requested_by, NEW.requested_at)
       IS DISTINCT FROM (OLD.id, OLD.statement_id, OLD.teacher_id, OLD.kind, OLD.reason, OLD.snapshot, OLD.snapshot_hash, OLD.requested_by, OLD.requested_at) THEN
  RAISE EXCEPTION 'Statement action requests are closed once and never rewritten' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER statement_action_request_guard BEFORE UPDATE OR DELETE ON synyp_admin.statement_action_request
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.statement_action_request_guard();

-- The application role may open a dispute; closing it or cancelling the statement is
-- written only by the owner (confirm_statement_actions).
CREATE FUNCTION synyp_admin.statement_action_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."kind"::text <> 'DISPUTE' AND NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'Statement decisions are written only by a confirmed administrator decision' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER statement_action_guard BEFORE INSERT ON public."FinanceStatementAction"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.statement_action_guard();

-- A credit that returns the paid amount of a cancelled statement: owner only.
CREATE FUNCTION synyp_admin.credit_action_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."actionId" IS NOT NULL AND NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'Cancellation credits are written only by a confirmed administrator decision' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_action_guard BEFORE INSERT ON public."FinanceCredit"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.credit_action_guard();

-- Everything an administrator decides on for a statement. Raises when the action is
-- not possible (unknown or cancelled statement, no open dispute, used statement credit).
CREATE FUNCTION synyp_admin.statement_action_snapshot(p_statement_id text, p_kind text, p_reason text) RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public."FinanceStatement"%ROWTYPE; v_teacher_name text; v_disputed boolean; v_paid bigint;
 v_lines integer; v_line_total bigint; v_credits bigint;
BEGIN
 SELECT * INTO s FROM public."FinanceStatement" WHERE "id" = p_statement_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Statement not found' USING ERRCODE = '23514'; END IF;
 IF EXISTS (SELECT 1 FROM public."FinanceStatementAction" x WHERE x."statementId" = s."id" AND x."kind" = 'CANCEL') THEN
  RAISE EXCEPTION 'Statement already cancelled' USING ERRCODE = '23505';
 END IF;
 v_disputed := COALESCE((SELECT x."kind" = 'DISPUTE' FROM public."FinanceStatementAction" x
   WHERE x."statementId" = s."id" AND x."kind" IN ('DISPUTE', 'RESOLVE')
   ORDER BY x."createdAt" DESC, x."id" DESC LIMIT 1), false);
 IF p_kind = 'RESOLVE' AND NOT v_disputed THEN
  RAISE EXCEPTION 'No open dispute' USING ERRCODE = '23514';
 END IF;
 IF p_kind = 'CANCEL' AND EXISTS (SELECT 1 FROM public."FinanceCredit" c
    JOIN public."FinanceAllocation" a ON a."creditId" = c."id" WHERE c."statementId" = s."id") THEN
  RAISE EXCEPTION 'Statement credit already used' USING ERRCODE = '23514';
 END IF;
 SELECT count(*), COALESCE(sum(l."amountTiyn"), 0) INTO v_lines, v_line_total FROM public."FinanceLine" l WHERE l."statementId" = s."id";
 SELECT COALESCE(sum(a."amountTiyn"), 0) INTO v_paid FROM public."FinanceAllocation" a WHERE a."statementId" = s."id";
 SELECT COALESCE(sum(c."amountTiyn"), 0) INTO v_credits FROM public."FinanceCredit" c WHERE c."statementId" = s."id";
 SELECT "name" INTO v_teacher_name FROM public."User" WHERE "id" = s."teacherId";
 RETURN jsonb_build_object(
  'kind', 'STATEMENT_ACTION',
  'statementId', s."id",
  'billingMonth', s."billingMonth",
  'statementAmountTiyn', s."amountTiyn"::text,
  'lineCount', v_lines,
  'teacherId', s."teacherId",
  'teacherName', v_teacher_name,
  'action', p_kind,
  'reason', p_reason,
  'disputed', v_disputed,
  'paidTiyn', v_paid::text,
  'compensationTiyn', CASE WHEN p_kind = 'CANCEL' THEN (-v_line_total)::text ELSE '0' END,
  'creditReversalTiyn', CASE WHEN p_kind = 'CANCEL' THEN v_credits::text ELSE '0' END,
  'refundCreditTiyn', CASE WHEN p_kind = 'CANCEL' THEN v_paid::text ELSE '0' END
 );
END $$;

-- Public application: record what an administrator asked for. Idempotent for the same
-- action on the same snapshot; a different action supersedes the pending one.
CREATE FUNCTION synyp_admin.request_statement_action(p_statement_id text, p_kind text, p_reason text, p_requested_by text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_snap jsonb; v_hash text; v_existing synyp_admin.statement_action_request%ROWTYPE; v_id text; v_teacher text;
BEGIN
 IF NOT ((p_kind = 'RESOLVE' AND p_reason = 'REVIEW_COMPLETED')
      OR (p_kind = 'CANCEL' AND p_reason IN ('DUPLICATE_STATEMENT', 'WRONG_PERIOD'))) THEN
  RAISE EXCEPTION 'Statement action and reason do not match' USING ERRCODE = '22023';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_requested_by AND "role" = 'ADMIN' AND NOT "suspended") THEN
  RAISE EXCEPTION 'Statement action requests come from administrators' USING ERRCODE = '42501';
 END IF;
 SELECT "teacherId" INTO v_teacher FROM public."FinanceStatement" WHERE "id" = p_statement_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || COALESCE(v_teacher, ''), 0));
 v_snap := synyp_admin.statement_action_snapshot(p_statement_id, p_kind, p_reason);
 v_hash := encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex');
 SELECT * INTO v_existing FROM synyp_admin.statement_action_request WHERE statement_id = p_statement_id AND status = 'PENDING' FOR UPDATE;
 IF FOUND THEN
  IF v_existing.snapshot_hash = v_hash THEN RETURN v_existing.id; END IF;
  UPDATE synyp_admin.statement_action_request SET status = 'SUPERSEDED', closed_at = clock_timestamp() WHERE id = v_existing.id;
 END IF;
 v_id := gen_random_uuid()::text;
 INSERT INTO synyp_admin.statement_action_request(id, statement_id, teacher_id, kind, reason, snapshot, snapshot_hash, requested_by)
 VALUES (v_id, p_statement_id, v_snap->>'teacherId', p_kind, p_reason, v_snap, v_hash, p_requested_by);
 RETURN v_id;
END $$;

-- Public application: which statements of a teacher wait for a confirmed action.
CREATE FUNCTION synyp_admin.pending_statement_action_events(p_teacher_id text)
RETURNS TABLE (statement_id text, kind text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.statement_id, q.kind, q.requested_at FROM synyp_admin.statement_action_request q
      WHERE q.teacher_id = p_teacher_id AND q.status = 'PENDING' $$;

-- Trusted path: pending requests with the exact canonical text that is hashed.
CREATE FUNCTION synyp_admin.pending_statement_action_requests()
RETURNS TABLE (request_id text, snapshot_text text, snapshot_hash text, requested_by_email text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.id, q.snapshot::text, q.snapshot_hash, u."email", q.requested_at
      FROM synyp_admin.statement_action_request q LEFT JOIN public."User" u ON u."id" = q.requested_by
      WHERE q.status = 'PENDING'
      ORDER BY q.teacher_id, q.snapshot->>'billingMonth', q.id $$;

-- Trusted path: decide a batch of statement actions. Returns the batch id, DENIED or LOCKED.
CREATE FUNCTION synyp_admin.confirm_statement_actions(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE mfa record; q synyp_admin.statement_action_request%ROWTYPE; item record; r record;
 v_teacher text; v_batch text; v_snap jsonb; v_action text; v_paid bigint; v_count integer := 0; v_teachers text[] := '{}';
BEGIN
 SELECT * INTO mfa FROM synyp_admin.consume_finance_totp(p_actor_email, p_code);
 IF mfa.status <> 'OK' THEN RETURN mfa.status; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'A batch holds 1 to 100 requests' USING ERRCODE = '22023';
 END IF;
 FOR v_teacher IN SELECT DISTINCT q2.teacher_id FROM jsonb_array_elements(p_items) AS i(v)
   JOIN synyp_admin.statement_action_request q2 ON q2.id = i.v->>'requestId' ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || v_teacher, 0));
  v_teachers := v_teachers || v_teacher;
 END LOOP;
 v_batch := gen_random_uuid()::text;
 FOR item IN SELECT i.v->>'requestId' AS request_id, i.v->>'snapshotHash' AS shown_hash
   FROM jsonb_array_elements(p_items) AS i(v)
   LEFT JOIN synyp_admin.statement_action_request q2 ON q2.id = i.v->>'requestId'
   ORDER BY q2.teacher_id, q2.snapshot->>'billingMonth', q2.id LOOP
  SELECT * INTO q FROM synyp_admin.statement_action_request WHERE id = item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status <> 'PENDING' THEN
   RAISE EXCEPTION 'Statement action request % is not pending', item.request_id USING ERRCODE = '40001';
  END IF;
  IF item.shown_hash IS DISTINCT FROM q.snapshot_hash THEN
   RAISE EXCEPTION 'Statement action request % was shown with another snapshot', q.id USING ERRCODE = '40001';
  END IF;
  v_snap := synyp_admin.statement_action_snapshot(q.statement_id, q.kind, q.reason);
  IF encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex') <> q.snapshot_hash THEN
   RAISE EXCEPTION 'Statement % changed after the request', q.statement_id USING ERRCODE = '40001';
  END IF;
  v_action := gen_random_uuid()::text;
  INSERT INTO public."FinanceStatementAction"("id", "statementId", "kind", "actorId", "reason")
  VALUES (v_action, q.statement_id, q.kind::public."StatementActionKind", mfa.actor_id, q.reason);
  IF q.kind = 'CANCEL' THEN
   FOR r IN SELECT l."id", l."amountTiyn" FROM public."FinanceLine" l WHERE l."statementId" = q.statement_id ORDER BY l."id" LOOP
    INSERT INTO public."FinanceCompensation"("id", "lineId", "actionId", "amountTiyn")
    VALUES (gen_random_uuid()::text, r."id", v_action, -r."amountTiyn");
   END LOOP;
   FOR r IN SELECT c."id", c."amountTiyn" FROM public."FinanceCredit" c WHERE c."statementId" = q.statement_id ORDER BY c."id" LOOP
    INSERT INTO public."FinanceCreditReversal"("id", "creditId", "actionId", "amountTiyn")
    VALUES (gen_random_uuid()::text, r."id", v_action, r."amountTiyn");
   END LOOP;
   SELECT COALESCE(sum(a."amountTiyn"), 0) INTO v_paid FROM public."FinanceAllocation" a WHERE a."statementId" = q.statement_id;
   IF v_paid > 0 THEN
    INSERT INTO public."FinanceCredit"("id", "teacherId", "amountTiyn", "actionId")
    VALUES (gen_random_uuid()::text, q.teacher_id, v_paid, v_action);
   END IF;
  END IF;
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.statement-action-confirmed.' || q.kind || '.' || q.reason, q.statement_id);
  UPDATE synyp_admin.statement_action_request SET status = 'CONFIRMED', closed_at = clock_timestamp(), batch_id = v_batch WHERE id = q.id;
  v_count := v_count + 1;
 END LOOP;
 FOREACH v_teacher IN ARRAY v_teachers LOOP
  PERFORM synyp_admin.settle_credits(v_teacher);
 END LOOP;
 INSERT INTO synyp_admin.review_batch(id, actor_id, totp_step, items, kind)
 VALUES (v_batch, mfa.actor_id, mfa.step, p_items, 'STATEMENT_ACTION');
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.statement-action-batch.' || v_count, v_batch);
 RETURN v_batch;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;
