-- Stage 2a of the financial security architecture (owner decision of 11 November 2026,
-- docs/FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md): decisions on teacher declarations
-- (payments and refunds) leave the public application.
--
--  * The public application (synyp_runtime) may only REQUEST a decision:
--    synyp_admin.request_review() stores the request with a snapshot of the declaration
--    computed by the database and the SHA-256 of its canonical text.
--  * Only the trusted administrative path may DECIDE: synyp_admin.confirm_reviews(),
--    executable by synyp_finance_admin (ops/postgres/finance-admin-grants.sql) and used by
--    scripts/finance-admin.ts on the administrator's machine. It requires a fresh TOTP
--    step of the named administrator, re-computes every snapshot under the teacher locks
--    and refuses when it differs from the hash the tool displayed. One code may confirm a
--    batch only because every item is bound to its snapshot hash.
--  * synyp_runtime loses INSERT on "TuitionReview" (ops/postgres/runtime-grants.sql);
--    a REVERSAL event may be written only by the owner (i.e. by confirm_reviews()).
-- The commission rules are unchanged: the decision rows are the same as before.

CREATE TABLE synyp_admin.review_request (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES public."TuitionEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  teacher_id text NOT NULL,
  decision "FinanceDecision" NOT NULL,
  reason text NOT NULL,
  snapshot jsonb NOT NULL,
  snapshot_hash text NOT NULL CHECK (snapshot_hash ~ '^[0-9a-f]{64}$'),
  requested_by text NOT NULL,
  requested_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'SUPERSEDED')),
  batch_id text,
  closed_at timestamptz(3),
  CHECK ((decision = 'APPROVED' AND reason = 'VERIFIED')
      OR (decision = 'REJECTED' AND reason IN ('NOT_CONFIRMED', 'DECLARATION_ERROR'))),
  CHECK ((status = 'PENDING') = (closed_at IS NULL)),
  CHECK ((status = 'CONFIRMED') = (batch_id IS NOT NULL))
);
CREATE UNIQUE INDEX review_request_one_pending ON synyp_admin.review_request(event_id) WHERE status = 'PENDING';
CREATE INDEX review_request_teacher ON synyp_admin.review_request(teacher_id, status);

CREATE TABLE synyp_admin.review_batch (
  id text PRIMARY KEY,
  actor_id text NOT NULL REFERENCES public."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  totp_step bigint NOT NULL,
  items jsonb NOT NULL,
  confirmed_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON synyp_admin.review_request, synyp_admin.review_batch FROM PUBLIC;

-- Requests change once (PENDING -> CONFIRMED or SUPERSEDED) and are never deleted;
-- batches are append-only.
CREATE FUNCTION synyp_admin.review_request_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' OR NEW.status = 'PENDING'
    OR (NEW.id, NEW.event_id, NEW.teacher_id, NEW.decision, NEW.reason, NEW.snapshot, NEW.snapshot_hash, NEW.requested_by, NEW.requested_at)
       IS DISTINCT FROM (OLD.id, OLD.event_id, OLD.teacher_id, OLD.decision, OLD.reason, OLD.snapshot, OLD.snapshot_hash, OLD.requested_by, OLD.requested_at) THEN
  RAISE EXCEPTION 'Review requests are closed once and never rewritten' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER review_request_guard BEFORE UPDATE OR DELETE ON synyp_admin.review_request
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.review_request_guard();
CREATE TRIGGER finance_immutable BEFORE UPDATE OR DELETE ON synyp_admin.review_batch
 FOR EACH ROW EXECUTE FUNCTION public.synyp_finance_immutable();

-- REVERSAL rows undo a payment or refund; only the owner (confirm_reviews) writes them.
CREATE FUNCTION synyp_admin.tuition_reversal_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."kind" = 'REVERSAL' AND NOT (current_user = 'synyp_owner'
    OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN
  RAISE EXCEPTION 'Reversals are written only by a confirmed administrator decision' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tuition_reversal_guard BEFORE INSERT ON public."TuitionEvent"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.tuition_reversal_guard();

-- TOTP step source for financial confirmations (same clock as verify_mfa).
CREATE FUNCTION synyp_admin.current_step() RETURNS bigint
LANGUAGE sql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$ SELECT floor(extract(epoch FROM clock_timestamp()) / 30)::bigint $$;

-- Everything an administrator decides on, computed from the ledger. Raises when the
-- event cannot be decided (unknown, reversal, already reviewed). Money as text.
CREATE FUNCTION synyp_admin.review_snapshot(p_event_id text, p_decision "FinanceDecision", p_reason text) RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e public."TuitionEvent"%ROWTYPE; l public."CommissionLesson"%ROWTYPE; o public."TuitionEvent"%ROWTYPE;
 refunded bigint := 0; teacher_name text;
BEGIN
 SELECT * INTO e FROM public."TuitionEvent" WHERE "id" = p_event_id;
 IF NOT FOUND OR e."kind" = 'REVERSAL' THEN
  RAISE EXCEPTION 'Declaration not found' USING ERRCODE = '23514';
 END IF;
 IF EXISTS (SELECT 1 FROM public."TuitionReview" WHERE "eventId" = e."id") THEN
  RAISE EXCEPTION 'Declaration already reviewed' USING ERRCODE = '23505';
 END IF;
 IF e."lessonId" IS NOT NULL THEN SELECT * INTO l FROM public."CommissionLesson" WHERE "id" = e."lessonId"; END IF;
 IF e."originalId" IS NOT NULL THEN
  SELECT * INTO o FROM public."TuitionEvent" WHERE "id" = e."originalId";
  SELECT COALESCE(sum(r."amountTiyn"), 0) INTO refunded FROM public."TuitionEvent" r
   JOIN public."TuitionReview" v ON v."eventId" = r."id" AND v."decision" = 'APPROVED'
   WHERE r."originalId" = o."id" AND r."kind" = 'REFUND';
 END IF;
 SELECT "name" INTO teacher_name FROM public."User" WHERE "id" = e."teacherId";
 RETURN jsonb_build_object(
  'kind', 'DECLARATION_REVIEW',
  'eventId', e."id",
  'eventKind', e."kind",
  'amountTiyn', e."amountTiyn"::text,
  'serviceMonth', e."serviceMonth",
  'reasonDeclared', e."reason",
  'declaredAt', to_char(e."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'teacherId', e."teacherId",
  'teacherName', teacher_name,
  'relationshipId', e."relationshipId",
  'enrollmentId', e."enrollmentId",
  'lessonId', e."lessonId",
  'lessonDate', to_char(l."localDate", 'YYYY-MM-DD'),
  'lessonConducted', l."conducted",
  'lessonPriceTiyn', l."priceTiyn"::text,
  'originalEventId', e."originalId",
  'originalAmountTiyn', o."amountTiyn"::text,
  'approvedRefundsBeforeTiyn', CASE WHEN e."originalId" IS NULL THEN NULL ELSE refunded::text END,
  'decision', p_decision::text,
  'reason', p_reason,
  'reversalTiyn', CASE WHEN p_decision = 'REJECTED' THEN e."amountTiyn"::text ELSE '0' END
 );
END $$;

-- The earlier-lesson rule of the first commission week: before the week is fixed, a
-- payment for a later lesson is decided only after every earlier one. A request is
-- refused while an earlier payment is neither decided nor requested; the confirmation
-- applies the strict rule (earlier items of a batch are decided first).
CREATE FUNCTION synyp_admin.earlier_undecided(p_event_id text, p_with_pending boolean) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
 SELECT EXISTS (
  SELECT 1 FROM public."TuitionEvent" e
  JOIN public."CommissionLesson" l ON l."id" = e."lessonId"
  JOIN public."ParentGroupRelationship" r ON r."id" = e."relationshipId"
  JOIN public."TuitionEvent" x ON x."relationshipId" = e."relationshipId" AND x."kind" = 'PAYMENT'
  JOIN public."CommissionLesson" xl ON xl."id" = x."lessonId" AND xl."localDate" < l."localDate"
  WHERE e."id" = p_event_id AND e."kind" = 'PAYMENT' AND r."weekStart" IS NULL
    AND NOT EXISTS (SELECT 1 FROM public."TuitionReview" v WHERE v."eventId" = x."id")
    AND (p_with_pending OR NOT EXISTS (SELECT 1 FROM synyp_admin.review_request q
                                       WHERE q.event_id = x."id" AND q.status = 'PENDING')))
$$;

-- Public application: record what an administrator asked for. Idempotent for the same
-- decision on the same snapshot; a different decision supersedes the pending one.
CREATE FUNCTION synyp_admin.request_review(p_event_id text, p_decision "FinanceDecision", p_reason text, p_requested_by text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE snap jsonb; hash text; existing synyp_admin.review_request%ROWTYPE; new_id text; teacher text;
BEGIN
 IF NOT ((p_decision = 'APPROVED' AND p_reason = 'VERIFIED')
      OR (p_decision = 'REJECTED' AND p_reason IN ('NOT_CONFIRMED', 'DECLARATION_ERROR'))) THEN
  RAISE EXCEPTION 'Review reason does not match the decision' USING ERRCODE = '22023';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_requested_by AND "role" = 'ADMIN' AND NOT "suspended") THEN
  RAISE EXCEPTION 'Review requests come from administrators' USING ERRCODE = '42501';
 END IF;
 SELECT "teacherId" INTO teacher FROM public."TuitionEvent" WHERE "id" = p_event_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || COALESCE(teacher, ''), 0));
 snap := synyp_admin.review_snapshot(p_event_id, p_decision, p_reason);
 IF p_decision = 'APPROVED' AND synyp_admin.earlier_undecided(p_event_id, false) THEN
  RAISE EXCEPTION 'Earlier declaration must be reviewed first' USING ERRCODE = '23514';
 END IF;
 hash := encode(sha256(convert_to(snap::text, 'UTF8')), 'hex');
 SELECT * INTO existing FROM synyp_admin.review_request WHERE event_id = p_event_id AND status = 'PENDING' FOR UPDATE;
 IF FOUND THEN
  IF existing.decision = p_decision AND existing.reason = p_reason AND existing.snapshot_hash = hash THEN
   RETURN existing.id;
  END IF;
  UPDATE synyp_admin.review_request SET status = 'SUPERSEDED', closed_at = clock_timestamp() WHERE id = existing.id;
 END IF;
 new_id := gen_random_uuid()::text;
 INSERT INTO synyp_admin.review_request(id, event_id, teacher_id, decision, reason, snapshot, snapshot_hash, requested_by)
 VALUES (new_id, p_event_id, snap->>'teacherId', p_decision, p_reason, snap, hash, p_requested_by);
 RETURN new_id;
END $$;

-- Public application: which declarations of a teacher wait for confirmation.
CREATE FUNCTION synyp_admin.pending_review_events(p_teacher_id text)
RETURNS TABLE (event_id text, decision "FinanceDecision", requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.event_id, q.decision, q.requested_at FROM synyp_admin.review_request q
      WHERE q.teacher_id = p_teacher_id AND q.status = 'PENDING' $$;

-- Trusted path: pending requests with the exact canonical text that is hashed.
CREATE FUNCTION synyp_admin.pending_review_requests()
RETURNS TABLE (request_id text, snapshot_text text, snapshot_hash text, requested_by_email text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT q.id, q.snapshot::text, q.snapshot_hash, u."email", q.requested_at
      FROM synyp_admin.review_request q LEFT JOIN public."User" u ON u."id" = q.requested_by
      WHERE q.status = 'PENDING'
      ORDER BY q.teacher_id, q.snapshot->>'lessonDate' NULLS FIRST, q.snapshot->>'declaredAt', q.id $$;

-- Trusted path: decide a batch. p_items = [{"requestId": ..., "snapshotHash": ...}] as
-- displayed by the trusted tool. Returns the batch id, or DENIED / LOCKED for a wrong
-- code (the failure counter persists because nothing is raised in that case).
CREATE FUNCTION synyp_admin.confirm_reviews(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor public."User"%ROWTYPE; f synyp_admin.mfa_factor%ROWTYPE; now_step bigint; matched bigint;
 q synyp_admin.review_request%ROWTYPE; e public."TuitionEvent"%ROWTYPE; l public."CommissionLesson"%ROWTYPE;
 item record; teacher text; batch text; snap jsonb; start date; refunded bigint; target bigint; reviews integer := 0;
BEGIN
 SELECT * INTO actor FROM public."User" WHERE "email" = lower(trim(p_actor_email));
 IF NOT FOUND OR actor."role" <> 'ADMIN' OR actor."suspended" OR NOT actor."emailVerified" THEN
  RAISE EXCEPTION 'An active administrator is required' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO f FROM synyp_admin.mfa_factor WHERE user_id = actor."id" FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'The administrator has no second factor' USING ERRCODE = '42501'; END IF;
 IF f.locked_until IS NOT NULL AND f.locked_until > clock_timestamp() THEN RETURN 'LOCKED'; END IF;
 -- A financial decision accepts only a fresh TOTP step, never a recovery code.
 IF p_code ~ '^[0-9]{6}$' THEN
  now_step := synyp_admin.current_step();
  SELECT st INTO matched FROM unnest(ARRAY[now_step - 1, now_step, now_step + 1]) AS st
   WHERE st > COALESCE(f.last_step, -1) AND synyp_admin.totp(f.secret, st) = p_code
   ORDER BY st DESC LIMIT 1;
 END IF;
 IF matched IS NULL THEN
  UPDATE synyp_admin.mfa_factor SET failed_attempts = failed_attempts + 1,
   locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN clock_timestamp() + interval '15 minutes' ELSE locked_until END
  WHERE user_id = f.user_id;
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, actor."id", 'FINANCE_CONFIRM_MFA_FAILED', actor."id");
  RETURN 'DENIED';
 END IF;
 UPDATE synyp_admin.mfa_factor SET last_step = matched, failed_attempts = 0, locked_until = NULL,
  last_verified_at = clock_timestamp() WHERE user_id = f.user_id;

 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'A batch holds 1 to 100 requests' USING ERRCODE = '22023';
 END IF;
 -- Teacher locks first, in a fixed order (the application takes them before row locks).
 FOR teacher IN SELECT DISTINCT q2.teacher_id FROM jsonb_array_elements(p_items) AS i(v)
   JOIN synyp_admin.review_request q2 ON q2.id = i.v->>'requestId' ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || teacher, 0));
 END LOOP;
 batch := gen_random_uuid()::text;
 FOR item IN SELECT i.v->>'requestId' AS request_id, i.v->>'snapshotHash' AS shown_hash
   FROM jsonb_array_elements(p_items) AS i(v)
   LEFT JOIN synyp_admin.review_request q2 ON q2.id = i.v->>'requestId'
   ORDER BY q2.teacher_id, q2.snapshot->>'lessonDate' NULLS FIRST, q2.snapshot->>'declaredAt', q2.id LOOP
  SELECT * INTO q FROM synyp_admin.review_request WHERE id = item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status <> 'PENDING' THEN
   RAISE EXCEPTION 'Review request % is not pending', item.request_id USING ERRCODE = '40001';
  END IF;
  IF item.shown_hash IS DISTINCT FROM q.snapshot_hash THEN
   RAISE EXCEPTION 'Review request % was shown with another snapshot', q.id USING ERRCODE = '40001';
  END IF;
  snap := synyp_admin.review_snapshot(q.event_id, q.decision, q.reason);
  IF encode(sha256(convert_to(snap::text, 'UTF8')), 'hex') <> q.snapshot_hash THEN
   RAISE EXCEPTION 'Declaration % changed after the request', q.event_id USING ERRCODE = '40001';
  END IF;
  SELECT * INTO e FROM public."TuitionEvent" WHERE "id" = q.event_id;
  IF q.decision = 'APPROVED' AND synyp_admin.earlier_undecided(e."id", true) THEN
   RAISE EXCEPTION 'Earlier declaration must be reviewed first' USING ERRCODE = '23514';
  END IF;
  IF q.decision = 'APPROVED' AND e."kind" = 'REFUND' THEN
   SELECT COALESCE(sum(r."amountTiyn"), 0) INTO refunded FROM public."TuitionEvent" r
    JOIN public."TuitionReview" v ON v."eventId" = r."id" AND v."decision" = 'APPROVED'
    WHERE r."originalId" = e."originalId" AND r."kind" = 'REFUND';
   IF refunded + e."amountTiyn" > (SELECT "amountTiyn" FROM public."TuitionEvent" WHERE "id" = e."originalId") THEN
    RAISE EXCEPTION 'Approved refunds would exceed the payment' USING ERRCODE = '23514';
   END IF;
  END IF;
  INSERT INTO public."TuitionReview"("id", "eventId", "actorId", "decision", "reason")
  VALUES (gen_random_uuid()::text, e."id", actor."id", q.decision, q.reason);
  IF q.decision = 'REJECTED' THEN
   INSERT INTO public."TuitionEvent"("id", "teacherId", "relationshipId", "enrollmentId", "lessonId", "serviceMonth",
     "kind", "originalId", "amountTiyn", "reason")
   VALUES (gen_random_uuid()::text, e."teacherId", e."relationshipId", e."enrollmentId", e."lessonId", e."serviceMonth",
     'REVERSAL', e."id", e."amountTiyn", q.reason)
   RETURNING * INTO e;
   INSERT INTO public."TuitionReview"("id", "eventId", "actorId", "decision", "reason")
   VALUES (gen_random_uuid()::text, e."id", actor."id", 'APPROVED', 'AUTOMATIC_REVERSAL');
   SELECT * INTO e FROM public."TuitionEvent" WHERE "id" = q.event_id;
  END IF;
  -- Audit markers previously written by the application (first commission week).
  IF e."lessonId" IS NOT NULL AND q.decision = 'APPROVED' THEN
   SELECT * INTO l FROM public."CommissionLesson" WHERE "id" = e."lessonId";
   start := COALESCE((SELECT w."proposedStart" FROM public."CommissionWeekRevision" w
                       WHERE w."relationshipId" = e."relationshipId" AND w."decision" = 'APPROVED'
                       ORDER BY w."sequence" DESC LIMIT 1),
                     (SELECT "weekStart" FROM public."ParentGroupRelationship" WHERE "id" = e."relationshipId"));
   IF e."kind" = 'PAYMENT' AND start IS NOT NULL AND l."conducted" AND l."localDate" < start THEN
    INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
    VALUES (gen_random_uuid()::text, actor."id", 'finance.week.earlier-lesson-after-issue', e."relationshipId");
   END IF;
   IF e."kind" = 'REFUND' AND EXISTS (SELECT 1 FROM public."ParentGroupRelationship" r
        WHERE r."id" = e."relationshipId" AND r."tariff" = 'ONE_WEEK_LESSON_VALUE' AND r."agreedTimezone" IS NOT NULL) THEN
    start := COALESCE(start, (SELECT min(xl."localDate") FROM public."TuitionEvent" x
      JOIN public."TuitionReview" v ON v."eventId" = x."id" AND v."decision" = 'APPROVED'
      JOIN public."CommissionLesson" xl ON xl."id" = x."lessonId" AND xl."conducted"
      WHERE x."relationshipId" = e."relationshipId" AND x."kind" = 'PAYMENT'));
    SELECT COALESCE(sum(CASE WHEN x."kind" = 'PAYMENT' THEN x."amountTiyn" ELSE -x."amountTiyn" END), 0) INTO target
     FROM public."TuitionEvent" x
     JOIN public."TuitionReview" v ON v."eventId" = x."id" AND v."decision" = 'APPROVED'
     JOIN public."CommissionLesson" xl ON xl."id" = x."lessonId" AND xl."conducted"
     WHERE x."relationshipId" = e."relationshipId" AND x."kind" IN ('PAYMENT', 'REFUND')
       AND xl."localDate" BETWEEN start AND start + 6;
    IF start IS NOT NULL AND target = 0 THEN
     INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
     VALUES (gen_random_uuid()::text, actor."id", 'finance.week.fully-refunded-review', e."relationshipId");
    END IF;
   END IF;
  END IF;
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, actor."id", 'finance.review-confirmed.' || q.decision::text || '.' || q.reason, e."id");
  UPDATE synyp_admin.review_request SET status = 'CONFIRMED', closed_at = clock_timestamp(), batch_id = batch WHERE id = q.id;
  reviews := reviews + 1;
 END LOOP;
 INSERT INTO synyp_admin.review_batch(id, actor_id, totp_step, items) VALUES (batch, actor."id", matched, p_items);
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, actor."id", 'finance.review-batch.' || reviews, batch);
 RETURN batch;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;
