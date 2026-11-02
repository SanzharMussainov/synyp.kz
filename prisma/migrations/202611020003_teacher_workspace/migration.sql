ALTER TYPE "RevisionStatus" ADD VALUE 'SUPERSEDED';
ALTER TABLE "TeacherProfile" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Group" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TeacherProfileRevision" ADD COLUMN "contactFlags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "GroupRevision" ADD COLUMN "contactFlags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "GroupRevision" ADD COLUMN "proposedCapacity" INTEGER;
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_proposedCapacity_check" CHECK ("proposedCapacity" IS NULL OR "proposedCapacity" BETWEEN 1 AND 1000);
CREATE UNIQUE INDEX "GroupRevision_one_working" ON "GroupRevision" ("groupId") WHERE "status" IN ('DRAFT', 'PENDING_REVIEW');
CREATE UNIQUE INDEX "TeacherProfileRevision_one_working" ON "TeacherProfileRevision" ("profileId") WHERE "status" IN ('DRAFT', 'PENDING_REVIEW');
