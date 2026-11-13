-- Trusted administrative path for financial decisions (migration 202611110001).
-- Run as schema owner after runtime-grants.sql, in every database that has the role.
-- synyp_finance_admin is a LOGIN role (NOINHERIT, no other memberships) whose password
-- lives only on the administrator's machine (e.g. a DPAPI-protected file), never in the
-- public application's environment. It can do nothing but list pending decision
-- requests and confirm them with a fresh TOTP code; every figure is recomputed by the
-- database. Further decision types will be added here one by one.
REVOKE ALL ON SCHEMA public, synyp_admin, synyp_crypto FROM synyp_finance_admin;
REVOKE ALL ON ALL TABLES IN SCHEMA public, synyp_admin FROM synyp_finance_admin;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public, synyp_admin, synyp_crypto FROM synyp_finance_admin;
GRANT USAGE ON SCHEMA synyp_admin TO synyp_finance_admin;
GRANT EXECUTE ON FUNCTION synyp_admin.pending_review_requests(), synyp_admin.confirm_reviews(text,text,jsonb) TO synyp_finance_admin;
GRANT EXECUTE ON FUNCTION synyp_admin.pending_transfer_requests(), synyp_admin.confirm_transfers(text,text,jsonb) TO synyp_finance_admin;
GRANT EXECUTE ON FUNCTION synyp_admin.pending_statement_action_requests(), synyp_admin.confirm_statement_actions(text,text,jsonb) TO synyp_finance_admin;
GRANT EXECUTE ON FUNCTION synyp_admin.pending_week_revision_requests(), synyp_admin.confirm_week_revisions(text,text,jsonb) TO synyp_finance_admin;
