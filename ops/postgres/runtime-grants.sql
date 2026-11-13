-- Run as schema owner after each successful migration. All grants are explicit.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO synyp_runtime;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC,synyp_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC,synyp_runtime;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC,synyp_runtime;
REVOKE ALL ON SCHEMA synyp_admin, synyp_crypto FROM PUBLIC,synyp_runtime;
REVOKE ALL ON ALL TABLES IN SCHEMA synyp_admin FROM PUBLIC,synyp_runtime;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA synyp_admin, synyp_crypto FROM PUBLIC,synyp_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE synyp_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT SELECT ON "CommissionPolicy","RetentionPolicy" TO synyp_runtime;
GRANT SELECT, INSERT ON "CommissionLesson","AuditEvent","ConsentRecord","EnrollmentEvent","TuitionEvent","FinanceRequest","FinanceStatementAction","FinanceTransfer" TO synyp_runtime;
-- Statement issue (migration 202611130004): statements, their lines and sources and all
-- credits are read-only for the application; it only requests an issue. The start of
-- the first commission week is written together with the first issued weekly line.
GRANT SELECT ON "FinanceStatement","FinanceLine","FinanceLineSource","FinanceCredit" TO synyp_runtime;
GRANT SELECT, INSERT, UPDATE ON "Account","AccountDeletionRequest","Application","Enrollment","Group","GroupRevision","TeacherProfile","TeacherProfileRevision" TO synyp_runtime;
GRANT SELECT, INSERT ON "ParentGroupRelationship" TO synyp_runtime;
GRANT UPDATE ("tariff","agreedLessonTiyn","agreedTimezone","termsAppliedAt","currency","parentId","groupId","commissionRateBps","qualifyingMonthLimit","createdAt") ON "ParentGroupRelationship" TO synyp_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON "ActionToken","OutboxMessage","RateLimitBucket","Category","City","ExamType","EducationLevel","Subject","GroupSchedule" TO synyp_runtime;
-- Only these trigger functions acquire row locks on immutable financial tables.
-- Trigger return type precludes ordinary invocation; no runtime EXECUTE or TRIGGER grants.
ALTER FUNCTION public.synyp_credit_allocation() SECURITY DEFINER SET search_path TO pg_catalog,public,pg_temp;
ALTER FUNCTION public.synyp_finance_source_guard() SECURITY DEFINER SET search_path TO pg_catalog,public,pg_temp;

GRANT SELECT, INSERT ON "TeacherContribution","ContributionComplaint" TO synyp_runtime;
GRANT UPDATE (status,reason,"decidedAt") ON "TeacherContribution" TO synyp_runtime;
GRANT UPDATE ("resolvedAt") ON "ContributionComplaint" TO synyp_runtime;
GRANT SELECT, INSERT ON "ReviewReminder","LessonConcern" TO synyp_runtime;
GRANT UPDATE ("resolvedAt") ON "LessonConcern" TO synyp_runtime;
-- Readiness and preflight checks read migration state only: no logs, checksums or writes.
GRANT SELECT ("migration_name","finished_at","rolled_back_at") ON "_prisma_migrations" TO synyp_runtime;
-- Week revision decisions: read-only tables. Since migration 202611130003 the application
-- only requests a decision; synyp_record_week_revision() is called by the trusted path.
GRANT SELECT ON "CommissionWeekRevision","CommissionWeekRevisionSource" TO synyp_runtime;
-- Administrator privileges (migration 202611090002): no UPDATE of User.role, no write of
-- Session."mfaVerifiedAt", no access to AdminMfaCredential or synyp_admin tables. Guard
-- triggers additionally protect ADMIN rows, administrator credentials and the MFA flag.
GRANT SELECT, INSERT ON "User" TO synyp_runtime;
GRANT UPDATE ("name","email","emailVerified","image","phone","city","suspended","updatedAt") ON "User" TO synyp_runtime;
GRANT SELECT, DELETE ON "Session" TO synyp_runtime;
GRANT INSERT ("id","token","expiresAt","createdAt","updatedAt","ipAddress","userAgent","userId") ON "Session" TO synyp_runtime;
GRANT USAGE ON SCHEMA synyp_admin TO synyp_runtime;
GRANT EXECUTE ON FUNCTION synyp_admin.verify_mfa(text,text), synyp_admin.mfa_status(text) TO synyp_runtime;
-- Declaration decisions (migration 202611110001): the application only requests them;
-- "TuitionReview" is read-only and confirmations run on the trusted path
-- (ops/postgres/finance-admin-grants.sql, scripts/finance-admin.ts).
GRANT SELECT ON "TuitionReview" TO synyp_runtime;
GRANT EXECUTE ON FUNCTION synyp_admin.request_review(text,"FinanceDecision",text,text), synyp_admin.pending_review_events(text) TO synyp_runtime;

-- Non-financial reference data and moderated level suggestions (migration 20).
GRANT SELECT, INSERT, UPDATE ON "ExamComponent","ExamComponentLink","TaxonomySuggestion" TO synyp_runtime;
-- Bank receipts (migration 202611130001): the application only requests the decision; receipts, transfer decisions and allocations
-- are read-only for it. A receipt-backed credit is refused by trigger.
GRANT SELECT ON "FinanceTransferDecision","FinanceReceipt","FinanceAllocation" TO synyp_runtime;
GRANT EXECUTE ON FUNCTION synyp_admin.request_transfer_review(text,"FinanceDecision",text,text,text), synyp_admin.pending_transfer_events(text) TO synyp_runtime;
-- synyp_admin.settle_credits() is called only inside the confirming functions since
-- migration 202611130004; the application has no EXECUTE on it any more.
-- Statement actions (migration 202611130002): the application opens disputes and only
-- requests RESOLVE and CANCEL; compensations and credit reversals are read-only for it.
-- RESOLVE/CANCEL actions and action-backed credits are refused by trigger.
GRANT SELECT ON "FinanceCompensation","FinanceCreditReversal" TO synyp_runtime;
GRANT EXECUTE ON FUNCTION synyp_admin.request_statement_action(text,text,text,text), synyp_admin.pending_statement_action_events(text) TO synyp_runtime;
GRANT EXECUTE ON FUNCTION synyp_admin.request_week_revision(text,text,bigint,"FinanceDecision",text,text), synyp_admin.pending_week_revision_events(text) TO synyp_runtime;
GRANT EXECUTE ON FUNCTION synyp_admin.request_statement_issue(text,text,bigint,integer,text), synyp_admin.pending_statement_issue_events(text) TO synyp_runtime;
