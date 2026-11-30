-- Launch promotion (owner decision of 30 November 2026): a parent-group relationship
-- whose first application is created before the end of the promotion gets the
-- LAUNCH_FREE tariff and never produces a Synyp commission. The tariff is fixed on the
-- relationship like any other (week_terms_guard forbids changing it). The database
-- assigns it itself: the application can neither choose LAUNCH_FREE after the end nor
-- avoid it while the promotion runs. The end is changed only by the owner role.

-- Prisma sends this file as one script, so the label is added inside the transaction
-- below; that is allowed (PostgreSQL 12+) because nothing here uses the label at creation
-- time: plpgsql bodies are resolved when they run.
ALTER TYPE public."CommissionTariff" ADD VALUE IF NOT EXISTS 'LAUNCH_FREE';

BEGIN;

CREATE TABLE synyp_admin.commission_promotion (
  tariff text PRIMARY KEY CHECK (tariff = 'LAUNCH_FREE'),
  ends_at timestamptz(3) NOT NULL
);
REVOKE ALL ON synyp_admin.commission_promotion FROM PUBLIC;
-- 1 January 2027, 00:00 in Almaty (UTC+5 since 1 March 2024). A fixed offset, so the
-- cutoff does not depend on the server's time zone database.
INSERT INTO synyp_admin.commission_promotion (tariff, ends_at)
VALUES ('LAUNCH_FREE', timestamptz '2027-01-01 00:00:00+05');

-- Runs as the owner (it reads the promotion), so current_user is always the owner here:
-- who writes is judged by session_user. Trusted writers are superusers and members of
-- synyp_owner (operators and migrations through synyp_migrator); synyp_runtime is neither.
CREATE FUNCTION synyp_admin.launch_tariff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE active boolean;
BEGIN
 SELECT COALESCE(bool_or(now() < p.ends_at), false) INTO active
   FROM synyp_admin.commission_promotion p WHERE p.tariff = 'LAUNCH_FREE';
 -- New relationships never get the historical tariff (AGENTS.md); fixtures and
 -- operators that stage history write it as trusted writers. to_regrole: a database
 -- without the role setup must still accept ordinary applications.
 IF NEW.tariff = 'LEGACY_THREE_MONTH_PERCENT' AND NOT (
    COALESCE((SELECT r.rolsuper FROM pg_roles r WHERE r.rolname = session_user), false)
    OR (to_regrole('synyp_owner') IS NOT NULL
        AND pg_has_role(session_user, to_regrole('synyp_owner'), 'MEMBER'))) THEN
  RAISE EXCEPTION 'New relationships never get the legacy tariff' USING ERRCODE = '42501';
 END IF;
 IF NEW.tariff = 'LAUNCH_FREE' AND NOT active THEN
  RAISE EXCEPTION 'The launch tariff is assigned only by the database during the promotion'
   USING ERRCODE = '42501';
 END IF;
 IF NEW.tariff = 'ONE_WEEK_LESSON_VALUE' AND active THEN
  NEW.tariff := 'LAUNCH_FREE';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synyp_admin.launch_tariff() FROM PUBLIC;
CREATE TRIGGER launch_tariff BEFORE INSERT ON public."ParentGroupRelationship"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.launch_tariff();

-- A launch-promotion relationship stays with its parent and group: moving it would hand
-- the free tariff to another parent or another teacher's group after the promotion.
CREATE FUNCTION synyp_admin.launch_relationship_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF OLD."tariff" = 'LAUNCH_FREE' AND (NEW."parentId" IS DISTINCT FROM OLD."parentId"
    OR NEW."groupId" IS DISTINCT FROM OLD."groupId") THEN
  RAISE EXCEPTION 'A launch-promotion relationship cannot be moved' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synyp_admin.launch_relationship_guard() FROM PUBLIC;
CREATE TRIGGER launch_relationship_guard BEFORE UPDATE ON public."ParentGroupRelationship"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.launch_relationship_guard();

-- No declaration and no commission line for a launch-promotion relationship, whoever
-- writes it (the trusted statement path included). Two functions: CommissionLesson and
-- TuitionEvent have no "tariff" column, and plpgsql does not short-circuit a reference
-- to a missing record field.
CREATE FUNCTION synyp_admin.launch_ledger_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF EXISTS (SELECT FROM public."ParentGroupRelationship" r
            WHERE r."id" = NEW."relationshipId" AND r."tariff" = 'LAUNCH_FREE') THEN
  RAISE EXCEPTION 'No commission for a launch-promotion relationship' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synyp_admin.launch_ledger_guard() FROM PUBLIC;
CREATE TRIGGER launch_ledger_guard BEFORE INSERT ON public."TuitionEvent"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.launch_ledger_guard();
CREATE TRIGGER launch_ledger_guard BEFORE INSERT ON public."CommissionLesson"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.launch_ledger_guard();

CREATE FUNCTION synyp_admin.launch_line_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF NEW."tariff" = 'LAUNCH_FREE'
  OR EXISTS (SELECT FROM public."ParentGroupRelationship" r
             WHERE r."id" = NEW."relationshipId" AND r."tariff" = 'LAUNCH_FREE') THEN
  RAISE EXCEPTION 'No commission for a launch-promotion relationship' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synyp_admin.launch_line_guard() FROM PUBLIC;
CREATE TRIGGER launch_line_guard BEFORE INSERT ON public."FinanceLine"
 FOR EACH ROW EXECUTE FUNCTION synyp_admin.launch_line_guard();

COMMIT;
