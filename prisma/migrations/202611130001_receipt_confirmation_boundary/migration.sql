-- Stage 2b of the financial security architecture (owner decision of 13 November 2026,
-- docs/FINANCE_RECEIPT_BOUNDARY_IMPLEMENTATION.md): confirmation of bank receipts leaves
-- the public application, with the same pattern as declaration decisions (migration
-- 202611110001).
--
--  * The public application (synyp_runtime) may only REQUEST a decision on a reported
--    transfer: synyp_admin.request_transfer_review() stores the request with a snapshot
--    computed by the database and its SHA-256.
--  * Only the trusted path may DECIDE: synyp_admin.confirm_transfers(), executable by
--    synyp_finance_admin, with a fresh TOTP step of the named administrator and the
--    snapshot hashes the tool displayed. It writes the receipt, the credit and the
--    decision and settles the teacher's credits.
--  * Credit settlement is one deterministic database function, synyp_admin.settle_credits().
--    The application calls it instead of inserting allocations itself.
--  * synyp_runtime loses INSERT on "FinanceTransferDecision", "FinanceReceipt" and
--    "FinanceAllocation" (ops/postgres/runtime-grants.sql); a credit backed by a receipt
--    may be written only by the owner (i.e. by confirm_transfers()).
-- The commission rules are unchanged: the rows written are the same as before.

CREATE TABLE synyp_admin.transfer_request (
  id text PRIMARY KEY,
  transfer_id text NOT NULL REFERENCES public."FinanceTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  teacher_id text NOT NULL,
  decision "FinanceDecision" NOT NULL,
  reason text NOT NULL,
  bank_reference text NOT NULL,
  snapshot jsonb NOT NULL,
  snapshot_hash text NOT NULL CHECK (snapshot_hash ~ '^[0-9a-f]{64}$'),
  requested_by text NOT NULL,
  requested_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'SUPERSEDED')),
  batch_id text,
  closed_at timestamptz(3),
  CHECK ((decision = 'APPROVED' AND reason = 'BANK_RECEIPT' AND bank_reference ~ '^[A-Z0-9-]{6,80}$')
      OR (decision = 'REJECTED' AND reason = 'NOT_CONFIRMED' AND bank_reference = '')),
  CHECK ((status = 'PENDING') = (closed_at IS NULL)),
  CHECK ((status = 'CONFIRMED') = (batch_id IS NOT NULL))
);
CREATE UNIQUE INDEX transfer_request_one_pending ON synyp_admin.transfer_request(transfer_id) WHERE status = 'PENDING';
CREATE UNIQUE INDEX transfer_request_pending_reference ON synyp_admin.transfer_request(bank_reference)
  WHERE status = 'PENDING' AND bank_reference <> '';
CREATE INDEX transfer_request_teacher ON synyp_admin.transfer_request(teacher_id, status);
REVOKE ALL ON synyp_admin.transfer_request FROM PUBLIC;

-- Batches of every decision kind share one append-only table.
ALTER TABLE synyp_admin.review_batch ADD COLUMN kind text NOT NULL DEFAULT 'DECLARATION_REVIEW'
  CHECK (kind IN ('DECLARATION_REVIEW', 'TRANSFER_REVIEW'));

CREATE FUNCTION synyp_admin.transfer_request_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' OR NEW.status = 'PENDING'
    OR (NEW.id, NEW.transfer_id, NEW.teacher_id, NEW.decision, NEW.reason, NEW.bank_reference, NEW.snapshot, NEW.snapshot_hash, NEW.requested_by, NEW.requested_at)
       IS DISTINCT FROM (OLD.id, OLD.transfer_id, OLD.teacher_id, OLD.decision, OLD.reason, OLD.bank_reference, OLD.snapshot, OLD.snapshot_hash, OLD.requested_by, OLD.requested_at) THEN
  RAISE EXCEPTION 'Transfer requests are closed once and never rewritten' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transfer_request_guard BEFORE UPDATE OR DELETE ON synyp_admin.transfer_request
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.transfer_request_guard();

-- A credit backed by a bank receipt is written only by the owner (confirm_transfers).
CREATE FUNCTION synyp_admin.credit_receipt_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."receiptId" IS NOT NULL AND NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'Receipt credits are written only by a confirmed administrator decision' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_receipt_guard BEFORE INSERT ON public."FinanceCredit"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.credit_receipt_guard();

-- Applies every available credit of a teacher to the teacher's unpaid statements:
-- credits by creation time, statements by billing month, cancelled statements skipped.
-- The same rule the application used; now the only writer of "FinanceAllocation".
-- Safe for the application role: it can only perform the settlement the ledger implies.
CREATE FUNCTION synyp_admin.settle_credits(p_teacher_id text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE c record; s record; v_available bigint; v_due bigint; v_used bigint; v_count integer := 0;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || p_teacher_id, 0));
 FOR c IN
  SELECT cr."id",
         cr."amountTiyn"
         - COALESCE((SELECT sum(a."amountTiyn") FROM public."FinanceAllocation" a WHERE a."creditId" = cr."id"), 0)
         - COALESCE((SELECT r."amountTiyn" FROM public."FinanceCreditReversal" r WHERE r."creditId" = cr."id"), 0) AS available
  FROM public."FinanceCredit" cr WHERE cr."teacherId" = p_teacher_id
  ORDER BY cr."createdAt", cr."id"
 LOOP
  v_available := c.available;
  CONTINUE WHEN v_available <= 0;
  FOR s IN
   SELECT st."id", st."amountTiyn" FROM public."FinanceStatement" st
   WHERE st."teacherId" = p_teacher_id AND st."amountTiyn" > 0
     AND NOT EXISTS (SELECT 1 FROM public."FinanceStatementAction" x WHERE x."statementId" = st."id" AND x."kind" = 'CANCEL')
   ORDER BY st."billingMonth", st."id"
  LOOP
   EXIT WHEN v_available <= 0;
   v_due := s."amountTiyn" - COALESCE((SELECT sum(a."amountTiyn") FROM public."FinanceAllocation" a WHERE a."statementId" = s."id"), 0);
   CONTINUE WHEN v_due <= 0;
   v_used := LEAST(v_due, v_available);
   INSERT INTO public."FinanceAllocation"("id", "creditId", "statementId", "amountTiyn")
   VALUES (gen_random_uuid()::text, c."id", s."id", v_used);
   v_available := v_available - v_used;
   v_count := v_count + 1;
  END LOOP;
 END LOOP;
 RETURN v_count;
END $$;

-- Second factor for one financial confirmation: a fresh TOTP step of the named
-- administrator, never a recovery code. status = OK, DENIED or LOCKED; the failure
-- counter persists because nothing is raised for a wrong code.
CREATE FUNCTION synyp_admin.consume_finance_totp(p_actor_email text, p_code text,
  OUT actor_id text, OUT step bigint, OUT status text)
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE u public."User"%ROWTYPE; f synyp_admin.mfa_factor%ROWTYPE; v_now bigint;
BEGIN
 SELECT * INTO u FROM public."User" WHERE "email" = lower(trim(p_actor_email));
 IF NOT FOUND OR u."role" <> 'ADMIN' OR u."suspended" OR NOT u."emailVerified" THEN
  RAISE EXCEPTION 'An active administrator is required' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO f FROM synyp_admin.mfa_factor WHERE user_id = u."id" FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'The administrator has no second factor' USING ERRCODE = '42501'; END IF;
 actor_id := u."id";
 IF f.locked_until IS NOT NULL AND f.locked_until > clock_timestamp() THEN status := 'LOCKED'; RETURN; END IF;
 IF p_code ~ '^[0-9]{6}$' THEN
  v_now := synyp_admin.current_step();
  SELECT st INTO step FROM unnest(ARRAY[v_now - 1, v_now, v_now + 1]) AS st
   WHERE st > COALESCE(f.last_step, -1) AND synyp_admin.totp(f.secret, st) = p_code
   ORDER BY st DESC LIMIT 1;
 END IF;
 IF step IS NULL THEN
  UPDATE synyp_admin.mfa_factor SET failed_attempts = failed_attempts + 1,
   locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN clock_timestamp() + interval '15 minutes' ELSE locked_until END
  WHERE user_id = f.user_id;
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, u."id", 'FINANCE_CONFIRM_MFA_FAILED', u."id");
  status := 'DENIED'; RETURN;
 END IF;
 UPDATE synyp_admin.mfa_factor SET last_step = step, failed_attempts = 0, locked_until = NULL,
  last_verified_at = clock_timestamp() WHERE user_id = f.user_id;
 status := 'OK';
END $$;

-- Everything an administrator decides on for a reported transfer. Raises when the
-- transfer cannot be decided (unknown or already decided). Money as text.
CREATE FUNCTION synyp_admin.transfer_snapshot(p_transfer_id text, p_decision "FinanceDecision", p_reason text, p_bank_reference text) RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t public."FinanceTransfer"%ROWTYPE; s public."FinanceStatement"%ROWTYPE; v_teacher_name text;
BEGIN
 SELECT * INTO t FROM public."FinanceTransfer" WHERE "id" = p_transfer_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Transfer not found' USING ERRCODE = '23514'; END IF;
 IF EXISTS (SELECT 1 FROM public."FinanceTransferDecision" WHERE "transferId" = t."id") THEN
  RAISE EXCEPTION 'Transfer already decided' USING ERRCODE = '23505';
 END IF;
 SELECT * INTO s FROM public."FinanceStatement" WHERE "id" = t."statementId";
 SELECT "name" INTO v_teacher_name FROM public."User" WHERE "id" = s."teacherId";
 RETURN jsonb_build_object(
  'kind', 'TRANSFER_REVIEW',
  'transferId', t."id",
  'amountTiyn', t."amountTiyn"::text,
  'paymentDate', t."paymentDate",
  'reportedAt', to_char(t."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'statementId', s."id",
  'billingMonth', s."billingMonth",
  'statementAmountTiyn', s."amountTiyn"::text,
  'statementCancelled', EXISTS (SELECT 1 FROM public."FinanceStatementAction" x WHERE x."statementId" = s."id" AND x."kind" = 'CANCEL'),
  'teacherId', s."teacherId",
  'teacherName', v_teacher_name,
  'decision', p_decision::text,
  'reason', p_reason,
  'bankReference', p_bank_reference,
  'creditTiyn', CASE WHEN p_decision = 'APPROVED' THEN t."amountTiyn"::text ELSE '0' END
 );
END $$;

-- Public application: record what an administrator asked for. Idempotent for the same
-- decision on the same snapshot; a different decision supersedes the pending one.
CREATE FUNCTION synyp_admin.request_transfer_review(p_transfer_id text, p_decision "FinanceDecision", p_reason text,
  p_bank_reference text, p_requested_by text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_snap jsonb; v_hash text; v_existing synyp_admin.transfer_request%ROWTYPE; v_id text; v_teacher text;
BEGIN
 IF NOT ((p_decision = 'APPROVED' AND p_reason = 'BANK_RECEIPT' AND p_bank_reference ~ '^[A-Z0-9-]{6,80}$')
      OR (p_decision = 'REJECTED' AND p_reason = 'NOT_CONFIRMED' AND p_bank_reference = '')) THEN
  RAISE EXCEPTION 'Transfer decision, reason and bank reference do not match' USING ERRCODE = '22023';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_requested_by AND "role" = 'ADMIN' AND NOT "suspended") THEN
  RAISE EXCEPTION 'Transfer requests come from administrators' USING ERRCODE = '42501';
 END IF;
 SELECT s."teacherId" INTO v_teacher FROM public."FinanceTransfer" t
  JOIN public."FinanceStatement" s ON s."id" = t."statementId" WHERE t."id" = p_transfer_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || COALESCE(v_teacher, ''), 0));
 v_snap := synyp_admin.transfer_snapshot(p_transfer_id, p_decision, p_reason, p_bank_reference);
 IF p_decision = 'APPROVED' THEN
  IF (v_snap->>'statementCancelled')::boolean THEN
   RAISE EXCEPTION 'Statement is cancelled' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."FinanceReceipt" WHERE "bankReference" = p_bank_reference)
     OR EXISTS (SELECT 1 FROM synyp_admin.transfer_request q WHERE q.status = 'PENDING'
                AND q.bank_reference = p_bank_reference AND q.transfer_id <> p_transfer_id) THEN
   RAISE EXCEPTION 'Bank reference already used' USING ERRCODE = '23505';
  END IF;
 END IF;
 v_hash := encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex');
 SELECT * INTO v_existing FROM synyp_admin.transfer_request WHERE transfer_id = p_transfer_id AND status = 'PENDING' FOR UPDATE;
 IF FOUND THEN
  IF v_existing.snapshot_hash = v_hash THEN RETURN v_existing.id; END IF;
  UPDATE synyp_admin.transfer_request SET status = 'SUPERSEDED', closed_at = clock_timestamp() WHERE id = v_existing.id;
 END IF;
 v_id := gen_random_uuid()::text;
 INSERT INTO synyp_admin.transfer_request(id, transfer_id, teacher_id, decision, reason, bank_reference, snapshot, snapshot_hash, requested_by)
 VALUES (v_id, p_transfer_id, v_snap->>'teacherId', p_decision, p_reason, p_bank_reference, v_snap, v_hash, p_requested_by);
 RETURN v_id;
END $$;

-- Public application: which transfers of a teacher wait for confirmation.
CREATE FUNCTION synyp_admin.pending_transfer_events(p_teacher_id text)
RETURNS TABLE (transfer_id text, decision "FinanceDecision", requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.transfer_id, q.decision, q.requested_at FROM synyp_admin.transfer_request q
      WHERE q.teacher_id = p_teacher_id AND q.status = 'PENDING' $$;

-- Trusted path: pending requests with the exact canonical text that is hashed.
CREATE FUNCTION synyp_admin.pending_transfer_requests()
RETURNS TABLE (request_id text, snapshot_text text, snapshot_hash text, requested_by_email text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.id, q.snapshot::text, q.snapshot_hash, u."email", q.requested_at
      FROM synyp_admin.transfer_request q LEFT JOIN public."User" u ON u."id" = q.requested_by
      WHERE q.status = 'PENDING'
      ORDER BY q.teacher_id, q.snapshot->>'reportedAt', q.id $$;

-- Trusted path: decide a batch of transfer requests. p_items as displayed by the tool:
-- [{"requestId": ..., "snapshotHash": ...}]. Returns the batch id, DENIED or LOCKED.
CREATE FUNCTION synyp_admin.confirm_transfers(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE mfa record; q synyp_admin.transfer_request%ROWTYPE; t public."FinanceTransfer"%ROWTYPE;
 item record; v_teacher text; v_batch text; v_snap jsonb; v_receipt text; v_count integer := 0; v_teachers text[] := '{}';
BEGIN
 SELECT * INTO mfa FROM synyp_admin.consume_finance_totp(p_actor_email, p_code);
 IF mfa.status <> 'OK' THEN RETURN mfa.status; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'A batch holds 1 to 100 requests' USING ERRCODE = '22023';
 END IF;
 -- Teacher locks first, in a fixed order (the application takes them before row locks).
 FOR v_teacher IN SELECT DISTINCT q2.teacher_id FROM jsonb_array_elements(p_items) AS i(v)
   JOIN synyp_admin.transfer_request q2 ON q2.id = i.v->>'requestId' ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || v_teacher, 0));
  v_teachers := v_teachers || v_teacher;
 END LOOP;
 v_batch := gen_random_uuid()::text;
 FOR item IN SELECT i.v->>'requestId' AS request_id, i.v->>'snapshotHash' AS shown_hash
   FROM jsonb_array_elements(p_items) AS i(v)
   LEFT JOIN synyp_admin.transfer_request q2 ON q2.id = i.v->>'requestId'
   ORDER BY q2.teacher_id, q2.snapshot->>'reportedAt', q2.id LOOP
  SELECT * INTO q FROM synyp_admin.transfer_request WHERE id = item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status <> 'PENDING' THEN
   RAISE EXCEPTION 'Transfer request % is not pending', item.request_id USING ERRCODE = '40001';
  END IF;
  IF item.shown_hash IS DISTINCT FROM q.snapshot_hash THEN
   RAISE EXCEPTION 'Transfer request % was shown with another snapshot', q.id USING ERRCODE = '40001';
  END IF;
  v_snap := synyp_admin.transfer_snapshot(q.transfer_id, q.decision, q.reason, q.bank_reference);
  IF encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex') <> q.snapshot_hash THEN
   RAISE EXCEPTION 'Transfer % changed after the request', q.transfer_id USING ERRCODE = '40001';
  END IF;
  SELECT * INTO t FROM public."FinanceTransfer" WHERE "id" = q.transfer_id;
  IF q.decision = 'APPROVED' THEN
   IF (v_snap->>'statementCancelled')::boolean THEN
    RAISE EXCEPTION 'Statement is cancelled' USING ERRCODE = '23514';
   END IF;
   IF EXISTS (SELECT 1 FROM public."FinanceReceipt" WHERE "bankReference" = q.bank_reference) THEN
    RAISE EXCEPTION 'Bank reference already used' USING ERRCODE = '23505';
   END IF;
   v_receipt := gen_random_uuid()::text;
   INSERT INTO public."FinanceReceipt"("id", "transferId", "bankReference", "amountTiyn", "actorId")
   VALUES (v_receipt, t."id", q.bank_reference, t."amountTiyn", mfa.actor_id);
   INSERT INTO public."FinanceCredit"("id", "teacherId", "amountTiyn", "receiptId")
   VALUES (gen_random_uuid()::text, q.teacher_id, t."amountTiyn", v_receipt);
  END IF;
  INSERT INTO public."FinanceTransferDecision"("id", "transferId", "decision", "actorId", "reason")
  VALUES (gen_random_uuid()::text, t."id", q.decision, mfa.actor_id, q.reason);
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.transfer-confirmed.' || q.decision::text || '.' || q.reason, t."id");
  UPDATE synyp_admin.transfer_request SET status = 'CONFIRMED', closed_at = clock_timestamp(), batch_id = v_batch WHERE id = q.id;
  v_count := v_count + 1;
 END LOOP;
 FOREACH v_teacher IN ARRAY v_teachers LOOP
  PERFORM synyp_admin.settle_credits(v_teacher);
 END LOOP;
 INSERT INTO synyp_admin.review_batch(id, actor_id, totp_step, items, kind)
 VALUES (v_batch, mfa.actor_id, mfa.step, p_items, 'TRANSFER_REVIEW');
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.transfer-batch.' || v_count, v_batch);
 RETURN v_batch;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;
