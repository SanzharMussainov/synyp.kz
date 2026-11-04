ALTER TABLE "AdminMfaCredential" ADD COLUMN "lastStep" bigint, ADD COLUMN "pendingSessionId" text;
ALTER TABLE "Session" ADD COLUMN "mfaVerifiedAt" timestamptz(3);
