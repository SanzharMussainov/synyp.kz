-- Guest applications (owner decision of 1 December 2026): a parent may apply without an
-- account, with a name and a WhatsApp phone. The application machinery, the
-- parent-group relationship (the commission unit) and the contact rules stay the same:
-- the guest is a hidden PARENT user identified by the normalized phone.
--  * one guest user per phone (partial unique index), so a repeated application to the
--    same group reuses the same relationship and creates no new commission;
--  * the name a guest typed is kept on each application ("guestName"), never on the
--    shared user: one guest cannot be recognised across groups by its name;
--  * a guest never has a confirmed email, so the mail queue, review reminders and
--    reviews (which require a confirmed parent) never reach it;
--  * a guest never signs in: no Account, Session or ActionToken may belong to it;
--  * synyp_runtime receives no UPDATE on "guest" (ops/postgres/runtime-grants.sql lists
--    its User columns explicitly), so a registered user cannot become a guest or back.
-- The teacher still sees the phone only after approving (src/modules/applications).

BEGIN;

ALTER TABLE public."User" ADD COLUMN "guest" boolean NOT NULL DEFAULT false;
ALTER TABLE public."User" ADD CONSTRAINT "User_guest_parent"
  CHECK (NOT "guest" OR ("role" = 'PARENT' AND NOT "emailVerified"));
CREATE UNIQUE INDEX "User_guest_phone_key" ON public."User" ("phone") WHERE "guest";
ALTER TABLE public."Application" ADD COLUMN "guestName" varchar(60);

CREATE FUNCTION synyp_admin.guest_sign_in_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public."User" u WHERE u."id" = NEW."userId" AND u."guest") THEN
  RAISE EXCEPTION 'A guest parent has no sign-in' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synyp_admin.guest_sign_in_guard() FROM PUBLIC;

CREATE TRIGGER guest_account_guard BEFORE INSERT OR UPDATE ON public."Account"
  FOR EACH ROW EXECUTE FUNCTION synyp_admin.guest_sign_in_guard();
CREATE TRIGGER guest_session_guard BEFORE INSERT OR UPDATE ON public."Session"
  FOR EACH ROW EXECUTE FUNCTION synyp_admin.guest_sign_in_guard();
CREATE TRIGGER guest_token_guard BEFORE INSERT OR UPDATE ON public."ActionToken"
  FOR EACH ROW EXECUTE FUNCTION synyp_admin.guest_sign_in_guard();

COMMIT;
