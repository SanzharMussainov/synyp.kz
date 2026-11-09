-- Roles must already exist. Use only after verified restore with writers stopped.
-- Restrict adoption to the explicitly inventoried Synyp application objects.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TEMP TABLE expected_tables(name text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO expected_tables VALUES
('User'),('Session'),('Account'),('Verification'),('ConsentRecord'),('ActionToken'),('RateLimitBucket'),('AccountDeletionRequest'),('RetentionPolicy'),('AdminMfaCredential'),('AuditEvent'),('OutboxMessage'),('TeacherProfile'),('Group'),('ParentGroupRelationship'),('Category'),('Subject'),('City'),('EducationLevel'),('ExamType'),('TeacherProfileRevision'),('GroupRevision'),('GroupSchedule'),('Enrollment'),('Application'),('EnrollmentEvent'),('CommissionPolicy'),('CommissionLesson'),('TuitionEvent'),('TuitionReview'),('FinanceRequest'),('FinanceStatement'),('FinanceLine'),('FinanceLineSource'),('FinanceStatementAction'),('FinanceCompensation'),('FinanceTransfer'),('FinanceTransferDecision'),('FinanceReceipt'),('FinanceCredit'),('FinanceCreditReversal'),('FinanceAllocation'),('TeacherContribution'),('ContributionComplaint'),('ReviewReminder'),('LessonConcern'),('CommissionWeekRevision'),('CommissionWeekRevisionSource'),('_prisma_migrations');
DO $$ DECLARE r record; BEGIN
 IF to_regclass('public."_prisma_migrations"') IS NULL OR to_regclass('public."User"') IS NULL THEN RAISE EXCEPTION 'Expected Synyp database'; END IF;
 IF EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind NOT IN ('i','I') AND (relkind<>'r' OR relname NOT IN (SELECT name FROM expected_tables))) THEN RAISE EXCEPTION 'Unexpected public relation; inventory required'; END IF;
 IF EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND (proname NOT IN ('synyp_finance_immutable','synyp_tuition_reference','synyp_finance_line_owner','synyp_statement_total','synyp_credit_allocation','synyp_finance_source_guard','synyp_finance_seal','synyp_week_terms_guard','synyp_week_lesson_guard','synyp_contribution_guard','synyp_week_revision_guard','synyp_week_revision_source_guard') OR pronargs<>0 OR prorettype<>'trigger'::regtype) AND oid::regprocedure::text<>'synyp_record_week_revision(text,text,bigint,"FinanceDecision",text,text)') THEN RAISE EXCEPTION 'Unexpected function; review required'; END IF;
 FOR r IN SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO synyp_owner',r.relname); END LOOP;
 FOR r IN SELECT typname FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e' LOOP EXECUTE format('ALTER TYPE public.%I OWNER TO synyp_owner',r.typname); END LOOP;
 FOR r IN SELECT oid::regprocedure AS f FROM pg_proc WHERE pronamespace='public'::regnamespace LOOP EXECUTE format('ALTER FUNCTION %s OWNER TO synyp_owner',r.f); END LOOP;
END $$;
COMMIT;
