-- CreateEnum
CREATE TYPE "ContributionKind" AS ENUM ('AVATAR', 'REVIEW', 'REPLY');

-- CreateEnum
CREATE TYPE "ContributionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'RETIRED');

-- CreateTable
CREATE TABLE "TeacherContribution" (
    "id" TEXT NOT NULL,
    "kind" "ContributionKind" NOT NULL,
    "status" "ContributionStatus" NOT NULL DEFAULT 'PENDING',
    "teacherId" TEXT NOT NULL,
    "parentId" TEXT,
    "enrollmentId" TEXT,
    "fileKey" TEXT,
    "stars" INTEGER,
    "body" TEXT,
    "author" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "TeacherContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContributionComplaint" (
    "id" TEXT NOT NULL,
    "contributionId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContributionComplaint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TeacherContribution_fileKey_key" ON "TeacherContribution"("fileKey");

-- CreateIndex
CREATE INDEX "TeacherContribution_teacherId_kind_status_idx" ON "TeacherContribution"("teacherId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ContributionComplaint_contributionId_reporterId_key" ON "ContributionComplaint"("contributionId", "reporterId");
ALTER TABLE "TeacherContribution"
  ADD FOREIGN KEY ("teacherId") REFERENCES "TeacherProfile"("userId"),
  ADD FOREIGN KEY ("parentId") REFERENCES "User"("id"),
  ADD FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id"),
  ADD CHECK (
    (kind='AVATAR' AND "fileKey" IS NOT NULL AND "parentId" IS NULL AND body IS NULL AND stars IS NULL AND "enrollmentId" IS NULL)
    OR (kind='REVIEW' AND "parentId" IS NOT NULL AND "enrollmentId" IS NOT NULL AND stars IS NOT NULL AND stars BETWEEN 1 AND 5 AND length(body) BETWEEN 20 AND 1500 AND body IS NOT NULL AND "fileKey" IS NULL)
    OR (kind='REPLY' AND "parentId" IS NOT NULL AND body IS NOT NULL AND length(body) BETWEEN 1 AND 1500 AND stars IS NULL AND "fileKey" IS NULL AND "enrollmentId" IS NULL)
  );
CREATE UNIQUE INDEX contribution_current_version ON "TeacherContribution" ("teacherId",kind,COALESCE("parentId",''),status) WHERE status IN ('PENDING','APPROVED');
ALTER TABLE "ContributionComplaint"
  ADD FOREIGN KEY ("reporterId") REFERENCES "User"("id"),
  ADD FOREIGN KEY ("contributionId") REFERENCES "TeacherContribution"(id);
