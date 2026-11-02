-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ParticipationReason" AS ENUM ('SCHEDULE_CHANGED', 'NO_LONGER_NEEDED', 'LEVEL_MISMATCH', 'NO_SEATS', 'COURSE_COMPLETED', 'OTHER');

-- AlterTable
ALTER TABLE "Enrollment" ADD COLUMN     "applicationId" TEXT,
ADD COLUMN     "cancellationReason" "ParticipationReason",
ADD COLUMN     "endedReason" "ParticipationReason";

-- CreateTable
CREATE TABLE "Application" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "relationshipId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "educationLevelId" TEXT,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 0,
    "contactSharingAcceptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contactSharingVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionReason" "ParticipationReason",

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnrollmentEvent" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" "ParticipationReason",
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnrollmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionPolicy" (
    "key" TEXT NOT NULL,
    "rateBps" INTEGER NOT NULL DEFAULT 1000,
    "qualifyingMonthLimit" INTEGER NOT NULL DEFAULT 3,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CommissionPolicy_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Application_requestId_key" ON "Application"("requestId");

-- CreateIndex
CREATE INDEX "Application_relationshipId_createdAt_idx" ON "Application"("relationshipId", "createdAt");

-- CreateIndex
CREATE INDEX "Application_status_createdAt_idx" ON "Application"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Application_id_relationshipId_key" ON "Application"("id", "relationshipId");

-- CreateIndex
CREATE INDEX "EnrollmentEvent_enrollmentId_createdAt_idx" ON "EnrollmentEvent"("enrollmentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_applicationId_key" ON "Enrollment"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_applicationId_relationshipId_key" ON "Enrollment"("applicationId", "relationshipId");

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_applicationId_relationshipId_fkey" FOREIGN KEY ("applicationId", "relationshipId") REFERENCES "Application"("id", "relationshipId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_relationshipId_fkey" FOREIGN KEY ("relationshipId") REFERENCES "ParentGroupRelationship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "GroupRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_educationLevelId_fkey" FOREIGN KEY ("educationLevelId") REFERENCES "EducationLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnrollmentEvent" ADD CONSTRAINT "EnrollmentEvent_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Application_one_pending_relationship" ON "Application" ("relationshipId") WHERE "status" = 'PENDING';
ALTER TABLE "CommissionPolicy" ADD CONSTRAINT "CommissionPolicy_bounds" CHECK ("key" = 'default' AND "rateBps" BETWEEN 0 AND 10000 AND "qualifyingMonthLimit" BETWEEN 1 AND 120);
INSERT INTO "CommissionPolicy" ("key", "rateBps", "qualifyingMonthLimit", "updatedAt") VALUES ('default', 1000, 3, CURRENT_TIMESTAMP);
ALTER TABLE "Application" ADD CONSTRAINT "Application_decision_check" CHECK (("status" = 'PENDING' AND "decidedAt" IS NULL) OR ("status" <> 'PENDING' AND "decidedAt" IS NOT NULL));
