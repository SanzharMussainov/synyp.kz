-- Stage 1 of the financial security architecture (owner decision of 9 November 2026,
-- docs/ADMIN_PRIVILEGE_HARDENING_REPORT.md): the shared application role synyp_runtime can
-- no longer grant administrator powers, forge a verified second factor or read MFA secrets.
--
--  * synyp_admin schema, owned by synyp_owner: MFA factors (secret, replay step, lockout,
--    recovery hashes) that synyp_runtime cannot read; operator functions without runtime
--    EXECUTE; verify_mfa() and mfa_status() are the only runtime entry points.
--  * synyp_crypto schema: pgcrypto, used only for HMAC-SHA1 inside the TOTP check of
--    RFC 6238. No runtime USAGE.
--  * Guard triggers: only synyp_owner (operators, migrations, definer functions) or a
--    superuser may create an ADMIN, change any role, change an administrator's e-mail or
--    suspension, write an administrator's Account, or set Session."mfaVerifiedAt".
--  * ops/postgres/runtime-grants.sql removes runtime privileges on AdminMfaCredential,
--    UPDATE on Session and UPDATE of User.role.
--
-- The previous application-side factors (AdminMfaCredential, encrypted with
-- MFA_ENCRYPTION_KEY) cannot be read by the database and are not migrated: every
-- administrator is enrolled again by the operator (toptap_dev has none).

CREATE SCHEMA synyp_admin;
CREATE SCHEMA synyp_crypto;
CREATE EXTENSION pgcrypto WITH SCHEMA synyp_crypto;
REVOKE ALL ON SCHEMA synyp_admin, synyp_crypto FROM PUBLIC;

CREATE TABLE synyp_admin.mfa_factor (
  user_id text PRIMARY KEY REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  secret bytea NOT NULL CHECK (octet_length(secret) BETWEEN 20 AND 64),
  recovery_hashes text[] NOT NULL,
  enabled_at timestamptz(3) NOT NULL DEFAULT now(),
  last_step bigint,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz(3),
  last_verified_at timestamptz(3)
);
REVOKE ALL ON synyp_admin.mfa_factor FROM PUBLIC;

-- RFC 6238 / RFC 4226 (SHA-1, 6 digits, 30 seconds) on top of pgcrypto's HMAC, the same
-- construction as src/modules/auth/totp.ts; checked against the RFC 6238 test vectors.
CREATE FUNCTION synyp_admin.totp(p_secret bytea, p_step bigint) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE mac bytea; o integer; bin bigint;
BEGIN
 mac := synyp_crypto.hmac(int8send(p_step), p_secret, 'sha1');
 o := get_byte(mac, 19) & 15;
 bin := ((get_byte(mac, o) & 127)::bigint << 24) | (get_byte(mac, o + 1)::bigint << 16)
      | (get_byte(mac, o + 2)::bigint << 8) | get_byte(mac, o + 3)::bigint;
 RETURN lpad((bin % 1000000)::text, 6, '0');
END $$;

-- Who may perform an administrator-level change: the owner role (operators through
-- synyp_migrator, migrations, SECURITY DEFINER functions) or a superuser. The guard
-- triggers inline the same expression: they run with the writer's privileges, and the
-- runtime role has no EXECUTE on this schema's functions.
CREATE FUNCTION synyp_admin.trusted_writer() RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$ SELECT current_user = 'synyp_owner' OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) $$;

CREATE FUNCTION synyp_admin.user_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF (current_user = 'synyp_owner' OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN RETURN NEW; END IF;
 IF TG_OP = 'INSERT' THEN
  IF NEW."role" = 'ADMIN' THEN
   RAISE EXCEPTION 'Administrator accounts are created by the operator' USING ERRCODE = '42501';
  END IF;
 ELSE
  IF NEW."role" IS DISTINCT FROM OLD."role" THEN
   RAISE EXCEPTION 'Roles are changed by the operator' USING ERRCODE = '42501';
  END IF;
  IF OLD."role" = 'ADMIN' AND (NEW."email" IS DISTINCT FROM OLD."email"
     OR NEW."suspended" IS DISTINCT FROM OLD."suspended"
     OR (OLD."emailVerified" AND NOT NEW."emailVerified")
     OR NEW."id" IS DISTINCT FROM OLD."id") THEN
   RAISE EXCEPTION 'Administrator identity is changed by the operator' USING ERRCODE = '42501';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER admin_user_guard BEFORE INSERT OR UPDATE ON public."User"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.user_guard();

CREATE FUNCTION synyp_admin.account_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF (current_user = 'synyp_owner' OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN RETURN COALESCE(NEW, OLD); END IF;
 IF (TG_OP <> 'INSERT' AND EXISTS (SELECT 1 FROM public."User" WHERE "id" = OLD."userId" AND "role" = 'ADMIN'))
    OR (TG_OP <> 'DELETE' AND EXISTS (SELECT 1 FROM public."User" WHERE "id" = NEW."userId" AND "role" = 'ADMIN')) THEN
  RAISE EXCEPTION 'Administrator credentials are changed by the operator' USING ERRCODE = '42501';
 END IF;
 RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER admin_account_guard BEFORE INSERT OR UPDATE OR DELETE ON public."Account"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.account_guard();

CREATE FUNCTION synyp_admin.session_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF (current_user = 'synyp_owner' OR COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)) THEN RETURN NEW; END IF;
 IF (TG_OP = 'INSERT' AND NEW."mfaVerifiedAt" IS NOT NULL)
    OR (TG_OP = 'UPDATE' AND (NEW."mfaVerifiedAt" IS DISTINCT FROM OLD."mfaVerifiedAt"
        OR NEW."userId" IS DISTINCT FROM OLD."userId" OR NEW."token" IS DISTINCT FROM OLD."token")) THEN
  RAISE EXCEPTION 'The second factor is confirmed only by synyp_admin.verify_mfa' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER admin_session_guard BEFORE INSERT OR UPDATE ON public."Session"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.session_guard();

-- Runtime entry point: checks a TOTP or recovery code for one session. Called outside an
-- application transaction so that failed attempts and the lockout persist.
CREATE FUNCTION synyp_admin.verify_mfa(p_session_id text, p_code text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public."Session"%ROWTYPE; f synyp_admin.mfa_factor%ROWTYPE;
 now_step bigint; matched bigint; recovery text; totp_code boolean;
BEGIN
 IF p_code IS NULL OR p_code !~ '^([0-9]{6}|[a-f0-9]{24})$' THEN RETURN 'DENIED'; END IF;
 totp_code := length(p_code) = 6;
 SELECT * INTO s FROM public."Session" WHERE "id" = p_session_id AND "expiresAt" > clock_timestamp() FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public."User" u WHERE u."id" = s."userId"
    AND u."role" = 'ADMIN' AND u."emailVerified" AND NOT u."suspended") THEN
  RETURN 'DENIED';
 END IF;
 SELECT * INTO f FROM synyp_admin.mfa_factor WHERE user_id = s."userId" FOR UPDATE;
 IF NOT FOUND THEN RETURN 'NOT_ENROLLED'; END IF;
 IF f.locked_until IS NOT NULL AND f.locked_until > clock_timestamp() THEN RETURN 'LOCKED'; END IF;
 IF totp_code THEN
  now_step := floor(extract(epoch FROM clock_timestamp()) / 30)::bigint;
  SELECT st INTO matched FROM unnest(ARRAY[now_step - 1, now_step, now_step + 1]) AS st
   WHERE st > COALESCE(f.last_step, -1) AND synyp_admin.totp(f.secret, st) = p_code
   ORDER BY st DESC LIMIT 1;
 ELSE
  recovery := encode(sha256(convert_to(f.user_id || ':' || p_code, 'UTF8')), 'hex');
  IF recovery = ANY (f.recovery_hashes) THEN matched := 0; END IF;
 END IF;
 IF matched IS NULL THEN
  UPDATE synyp_admin.mfa_factor SET failed_attempts = failed_attempts + 1,
   locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN clock_timestamp() + interval '15 minutes' ELSE locked_until END
  WHERE user_id = f.user_id;
  INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
  VALUES (gen_random_uuid()::text, f.user_id, 'ADMIN_MFA_FAILED', f.user_id);
  RETURN 'DENIED';
 END IF;
 UPDATE synyp_admin.mfa_factor SET failed_attempts = 0, locked_until = NULL, last_verified_at = clock_timestamp(),
  last_step = CASE WHEN totp_code THEN matched ELSE last_step END,
  recovery_hashes = CASE WHEN totp_code THEN recovery_hashes ELSE array_remove(recovery_hashes, recovery) END
 WHERE user_id = f.user_id;
 UPDATE public."Session" SET "mfaVerifiedAt" = clock_timestamp() WHERE "id" = s."id";
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, f.user_id, CASE WHEN totp_code THEN 'ADMIN_MFA_VERIFIED' ELSE 'ADMIN_MFA_RECOVERY_USED' END, f.user_id);
 RETURN CASE WHEN totp_code THEN 'VERIFIED' ELSE 'RECOVERY' END;
END $$;

CREATE FUNCTION synyp_admin.mfa_status(p_user_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM synyp_admin.mfa_factor WHERE user_id = p_user_id) $$;

-- Operator functions: no runtime EXECUTE. Secrets and recovery hashes come from
-- scripts/admin-operator.ts running with the migrator (owner) connection.
CREATE FUNCTION synyp_admin.enroll_mfa(p_user_id text, p_secret bytea, p_recovery_hashes text[]) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NOT synyp_admin.trusted_writer() THEN RAISE EXCEPTION 'Operator only' USING ERRCODE = '42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_user_id AND "role" = 'ADMIN') THEN
  RAISE EXCEPTION 'MFA is enrolled for administrators only' USING ERRCODE = '23514';
 END IF;
 IF cardinality(p_recovery_hashes) <> 10 OR EXISTS (SELECT 1 FROM unnest(p_recovery_hashes) h WHERE h !~ '^[0-9a-f]{64}$') THEN
  RAISE EXCEPTION 'Ten SHA-256 recovery hashes are required' USING ERRCODE = '23514';
 END IF;
 INSERT INTO synyp_admin.mfa_factor(user_id, secret, recovery_hashes) VALUES (p_user_id, p_secret, p_recovery_hashes)
 ON CONFLICT (user_id) DO UPDATE SET secret = EXCLUDED.secret, recovery_hashes = EXCLUDED.recovery_hashes,
  enabled_at = now(), last_step = NULL, failed_attempts = 0, locked_until = NULL, last_verified_at = NULL;
 UPDATE public."Session" SET "mfaVerifiedAt" = NULL WHERE "userId" = p_user_id;
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, NULL, 'ADMIN_MFA_ENROLLED_BY_OPERATOR', p_user_id);
END $$;

CREATE FUNCTION synyp_admin.reset_mfa(p_user_id text) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NOT synyp_admin.trusted_writer() THEN RAISE EXCEPTION 'Operator only' USING ERRCODE = '42501'; END IF;
 DELETE FROM synyp_admin.mfa_factor WHERE user_id = p_user_id;
 UPDATE public."Session" SET "mfaVerifiedAt" = NULL WHERE "userId" = p_user_id;
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, NULL, 'ADMIN_MFA_RESET_BY_OPERATOR', p_user_id);
END $$;

CREATE FUNCTION synyp_admin.set_role(p_user_id text, p_role "Role") RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NOT synyp_admin.trusted_writer() THEN RAISE EXCEPTION 'Operator only' USING ERRCODE = '42501'; END IF;
 UPDATE public."User" SET "role" = p_role WHERE "id" = p_user_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = '23514'; END IF;
 IF p_role <> 'ADMIN' THEN DELETE FROM synyp_admin.mfa_factor WHERE user_id = p_user_id; END IF;
 DELETE FROM public."Session" WHERE "userId" = p_user_id;
 INSERT INTO public."AuditEvent"("id", "actorId", "action", "targetId")
 VALUES (gen_random_uuid()::text, NULL, 'ROLE_SET_BY_OPERATOR.' || p_role::text, p_user_id);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin FROM PUBLIC;

-- Decisions on week revisions now require an administrator with a factor enrolled in the
-- database. The body is otherwise identical to migration 202611090001.
CREATE OR REPLACE FUNCTION synyp_record_week_revision(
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
 IF NOT EXISTS (SELECT 1 FROM public."User" u JOIN synyp_admin.mfa_factor m ON m.user_id=u."id"
   WHERE u."id"=p_actor_id AND u."role"='ADMIN' AND u."suspended"=false AND u."emailVerified"=true) THEN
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

-- The application-side factors are retired: no runtime access to their secrets.
REVOKE ALL ON public."AdminMfaCredential" FROM PUBLIC;
