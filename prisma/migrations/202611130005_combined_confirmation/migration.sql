-- One administrator confirmation for all pending decision kinds (owner decision of
-- 13 November 2026, docs/FINANCE_ADMIN_SINGLE_CODE.md).
--
--  * synyp_admin.confirm_all() consumes ONE fresh TOTP step and confirms the listed
--    requests of every kind (declarations, bank receipts, statement actions, week
--    revisions, statement issues) by calling the existing confirm_* functions in one
--    transaction. Each request is still bound to the hash of its immutable snapshot and
--    re-checked by its own function; any refusal rolls the whole batch back.
--  * The step is handed to the confirm_* functions through synyp_admin.batch_grant, a
--    row that only confirm_all() writes, keyed by the current transaction and deleted
--    before it returns. consume_finance_totp() accepts it in place of a code.
--  * synyp_admin.confirm_reviews() now checks the second factor through
--    consume_finance_totp() like the other kinds; its decision logic is unchanged.
--  * The combined batch with the full list of requests and hashes is kept in
--    synyp_admin.combined_batch (append-only).
-- The separate commands keep working; the commission rules are unchanged.

CREATE TABLE synyp_admin.batch_grant (
  txid bigint PRIMARY KEY,
  actor_id text NOT NULL,
  step bigint NOT NULL,
  token text NOT NULL CHECK (token ~ '^[0-9a-f]{64}$')
);
REVOKE ALL ON synyp_admin.batch_grant FROM PUBLIC;

CREATE TABLE synyp_admin.combined_batch (
  id text PRIMARY KEY,
  actor_id text NOT NULL REFERENCES public."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  totp_step bigint NOT NULL,
  items jsonb NOT NULL,
  children jsonb NOT NULL,
  confirmed_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON synyp_admin.combined_batch FROM PUBLIC;
CREATE TRIGGER finance_immutable BEFORE UPDATE OR DELETE ON synyp_admin.combined_batch
 FOR EACH ROW EXECUTE FUNCTION public.synyp_finance_immutable();

CREATE OR REPLACE FUNCTION synyp_admin.consume_finance_totp(p_actor_email text, p_code text,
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
 -- Inside confirm_all(): the step this transaction has already consumed for the whole
 -- combined batch. The grant row exists only in that transaction, is written only by
 -- confirm_all() as the owner and is deleted before it returns; its token is never
 -- shown to anyone. Anything else that is not a fresh code counts as a failed attempt.
 IF p_code ~ '^grant:[0-9a-f]{64}$' THEN
  SELECT g.step INTO step FROM synyp_admin.batch_grant g
   WHERE g.txid = txid_current() AND g.actor_id = u."id" AND g.token = substr(p_code, 7);
  IF FOUND THEN status := 'OK'; RETURN; END IF;
  step := NULL;
 END IF;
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

CREATE OR REPLACE FUNCTION synyp_admin.confirm_reviews(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor public."User"%ROWTYPE; mfa record; matched bigint;
 q synyp_admin.review_request%ROWTYPE; e public."TuitionEvent"%ROWTYPE; l public."CommissionLesson"%ROWTYPE;
 item record; teacher text; batch text; snap jsonb; start date; refunded bigint; target bigint; reviews integer := 0;
BEGIN
 -- The second factor is checked by consume_finance_totp() since migration
 -- 202611130005, as for every other decision kind; the checks are the same.
 SELECT * INTO mfa FROM synyp_admin.consume_finance_totp(p_actor_email, p_code);
 IF mfa.status <> 'OK' THEN RETURN mfa.status; END IF;
 SELECT * INTO actor FROM public."User" WHERE "id" = mfa.actor_id;
 matched := mfa.step;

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

-- Trusted path: confirm requests of every kind with one fresh TOTP code. p_items is
-- {"reviews": [...], "transfers": [...], "actions": [...], "revisions": [...],
--  "issues": [...]}, each element {"requestId", "snapshotHash"} as for the separate
-- functions. Returns the combined batch id, DENIED or LOCKED.
CREATE FUNCTION synyp_admin.confirm_all(p_actor_email text, p_code text, p_items jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
-- public is needed by the existing ledger triggers (unqualified names); the
-- application role has no CREATE there, so nothing can be planted ahead of it.
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE mfa record; v_kind text; v_total integer := 0; v_teacher text; v_token text; v_child text;
 v_children jsonb := '{}'::jsonb; v_id text;
BEGIN
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'object'
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_items) AS k
               WHERE k NOT IN ('reviews', 'transfers', 'actions', 'revisions', 'issues')) THEN
  RAISE EXCEPTION 'A combined batch lists reviews, transfers, actions, revisions and issues' USING ERRCODE = '22023';
 END IF;
 FOR v_kind IN SELECT k FROM jsonb_object_keys(p_items) AS k LOOP
  IF jsonb_typeof(p_items->v_kind) IS DISTINCT FROM 'array' THEN
   RAISE EXCEPTION 'Combined batch part % is not a list', v_kind USING ERRCODE = '22023';
  END IF;
  v_total := v_total + jsonb_array_length(p_items->v_kind);
 END LOOP;
 IF v_total NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'A batch holds 1 to 100 requests' USING ERRCODE = '22023';
 END IF;
 SELECT * INTO mfa FROM synyp_admin.consume_finance_totp(p_actor_email, p_code);
 IF mfa.status <> 'OK' THEN RETURN mfa.status; END IF;
 -- All teacher locks first, in one fixed order across every kind.
 FOR v_teacher IN SELECT DISTINCT x.t FROM (
     SELECT q.teacher_id AS t FROM jsonb_array_elements(COALESCE(p_items->'reviews', '[]')) AS i(v)
       JOIN synyp_admin.review_request q ON q.id = i.v->>'requestId'
     UNION SELECT q.teacher_id FROM jsonb_array_elements(COALESCE(p_items->'transfers', '[]')) AS i(v)
       JOIN synyp_admin.transfer_request q ON q.id = i.v->>'requestId'
     UNION SELECT q.teacher_id FROM jsonb_array_elements(COALESCE(p_items->'actions', '[]')) AS i(v)
       JOIN synyp_admin.statement_action_request q ON q.id = i.v->>'requestId'
     UNION SELECT q.teacher_id FROM jsonb_array_elements(COALESCE(p_items->'revisions', '[]')) AS i(v)
       JOIN synyp_admin.week_revision_request q ON q.id = i.v->>'requestId'
     UNION SELECT q.teacher_id FROM jsonb_array_elements(COALESCE(p_items->'issues', '[]')) AS i(v)
       JOIN synyp_admin.statement_issue_request q ON q.id = i.v->>'requestId'
   ) x ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('finance-teacher:' || v_teacher, 0));
 END LOOP;
 v_token := encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex');
 INSERT INTO synyp_admin.batch_grant(txid, actor_id, step, token) VALUES (txid_current(), mfa.actor_id, mfa.step, v_token);
 -- Declarations first: everything else is computed from the reviewed ledger.
 IF jsonb_array_length(COALESCE(p_items->'reviews', '[]')) > 0 THEN
  v_child := synyp_admin.confirm_reviews(p_actor_email, 'grant:' || v_token, p_items->'reviews');
  IF v_child IN ('DENIED', 'LOCKED') THEN RAISE EXCEPTION 'Combined confirmation lost its grant' USING ERRCODE = 'XX000'; END IF;
  v_children := v_children || jsonb_build_object('reviews', v_child);
 END IF;
 IF jsonb_array_length(COALESCE(p_items->'transfers', '[]')) > 0 THEN
  v_child := synyp_admin.confirm_transfers(p_actor_email, 'grant:' || v_token, p_items->'transfers');
  IF v_child IN ('DENIED', 'LOCKED') THEN RAISE EXCEPTION 'Combined confirmation lost its grant' USING ERRCODE = 'XX000'; END IF;
  v_children := v_children || jsonb_build_object('transfers', v_child);
 END IF;
 IF jsonb_array_length(COALESCE(p_items->'actions', '[]')) > 0 THEN
  v_child := synyp_admin.confirm_statement_actions(p_actor_email, 'grant:' || v_token, p_items->'actions');
  IF v_child IN ('DENIED', 'LOCKED') THEN RAISE EXCEPTION 'Combined confirmation lost its grant' USING ERRCODE = 'XX000'; END IF;
  v_children := v_children || jsonb_build_object('actions', v_child);
 END IF;
 IF jsonb_array_length(COALESCE(p_items->'revisions', '[]')) > 0 THEN
  v_child := synyp_admin.confirm_week_revisions(p_actor_email, 'grant:' || v_token, p_items->'revisions');
  IF v_child IN ('DENIED', 'LOCKED') THEN RAISE EXCEPTION 'Combined confirmation lost its grant' USING ERRCODE = 'XX000'; END IF;
  v_children := v_children || jsonb_build_object('revisions', v_child);
 END IF;
 IF jsonb_array_length(COALESCE(p_items->'issues', '[]')) > 0 THEN
  v_child := synyp_admin.confirm_statement_issues(p_actor_email, 'grant:' || v_token, p_items->'issues');
  IF v_child IN ('DENIED', 'LOCKED') THEN RAISE EXCEPTION 'Combined confirmation lost its grant' USING ERRCODE = 'XX000'; END IF;
  v_children := v_children || jsonb_build_object('issues', v_child);
 END IF;
 DELETE FROM synyp_admin.batch_grant WHERE txid = txid_current();
 v_id := gen_random_uuid()::text;
 INSERT INTO synyp_admin.combined_batch(id, actor_id, totp_step, items, children)
 VALUES (v_id, mfa.actor_id, mfa.step, p_items, v_children);
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, mfa.actor_id, 'finance.combined-batch.' || v_total, v_id);
 RETURN v_id;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;
