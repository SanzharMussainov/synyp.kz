-- CreateEnum
-- Public catalog invariants are supplemented by CHECK constraints below.
CREATE TYPE "ListingStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LessonFormat" AS ENUM ('ONLINE', 'OFFLINE');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('ACTIVE', 'CANCELLATION_REQUESTED', 'CANCELLED', 'COMPLETED');

-- AlterTable
ALTER TABLE "TeacherProfile" ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publishedRevisionId" TEXT,
ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "Group" ADD COLUMN     "capacity" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "externallyOccupiedSeats" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publishedAt" TIMESTAMPTZ(3),
ADD COLUMN     "publishedRevisionId" TEXT,
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "status" "ListingStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subject" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "Subject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "City" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EducationLevel" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "EducationLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamType" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "ExamType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherProfileRevision" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "biography" TEXT NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedAt" TIMESTAMPTZ(3),
    "contactReviewRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeacherProfileRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupRevision" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "levelId" TEXT,
    "examId" TEXT,
    "format" "LessonFormat" NOT NULL,
    "cityId" TEXT,
    "venue" TEXT,
    "teachingLanguage" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Almaty',
    "startDate" DATE NOT NULL,
    "monthlyPriceTiyn" BIGINT NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedAt" TIMESTAMPTZ(3),
    "contactReviewRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupSchedule" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "GroupSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Enrollment" (
    "id" TEXT NOT NULL,
    "relationshipId" TEXT NOT NULL,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Enrollment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Subject_slug_key" ON "Subject"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "City_slug_key" ON "City"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "EducationLevel_slug_key" ON "EducationLevel"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ExamType_slug_key" ON "ExamType"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherProfileRevision_id_profileId_key" ON "TeacherProfileRevision"("id", "profileId");

-- CreateIndex
CREATE INDEX "GroupRevision_subjectId_format_cityId_monthlyPriceTiyn_idx" ON "GroupRevision"("subjectId", "format", "cityId", "monthlyPriceTiyn");

-- CreateIndex
CREATE UNIQUE INDEX "GroupRevision_id_groupId_key" ON "GroupRevision"("id", "groupId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupSchedule_revisionId_weekday_startMinute_key" ON "GroupSchedule"("revisionId", "weekday", "startMinute");

-- CreateIndex
CREATE INDEX "Enrollment_relationshipId_status_idx" ON "Enrollment"("relationshipId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherProfile_slug_key" ON "TeacherProfile"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherProfile_publishedRevisionId_key" ON "TeacherProfile"("publishedRevisionId");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherProfile_publishedRevisionId_userId_key" ON "TeacherProfile"("publishedRevisionId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Group_slug_key" ON "Group"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Group_publishedRevisionId_key" ON "Group"("publishedRevisionId");

-- CreateIndex
CREATE INDEX "Group_status_publishedAt_id_idx" ON "Group"("status", "publishedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Group_publishedRevisionId_id_key" ON "Group"("publishedRevisionId", "id");

-- AddForeignKey
ALTER TABLE "TeacherProfile" ADD CONSTRAINT "TeacherProfile_publishedRevisionId_userId_fkey" FOREIGN KEY ("publishedRevisionId", "userId") REFERENCES "TeacherProfileRevision"("id", "profileId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Group" ADD CONSTRAINT "Group_publishedRevisionId_id_fkey" FOREIGN KEY ("publishedRevisionId", "id") REFERENCES "GroupRevision"("id", "groupId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Subject" ADD CONSTRAINT "Subject_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherProfileRevision" ADD CONSTRAINT "TeacherProfileRevision_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TeacherProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "EducationLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ExamType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSchedule" ADD CONSTRAINT "GroupSchedule_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "GroupRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_relationshipId_fkey" FOREIGN KEY ("relationshipId") REFERENCES "ParentGroupRelationship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Group" ADD CONSTRAINT "Group_capacity_check" CHECK ("capacity" > 0 AND "externallyOccupiedSeats" >= 0 AND "externallyOccupiedSeats" <= "capacity");
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_price_check" CHECK ("monthlyPriceTiyn" >= 0 AND "monthlyPriceTiyn" <= 99999999999);
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_location_check" CHECK (("format" = 'OFFLINE' AND "cityId" IS NOT NULL) OR ("format" = 'ONLINE' AND "cityId" IS NULL AND "venue" IS NULL));
ALTER TABLE "GroupSchedule" ADD CONSTRAINT "GroupSchedule_time_check" CHECK ("weekday" BETWEEN 1 AND 7 AND "startMinute" >= 0 AND "endMinute" <= 1440 AND "endMinute" > "startMinute");
CREATE UNIQUE INDEX "Enrollment_one_active_relationship" ON "Enrollment" ("relationshipId") WHERE "status" IN ('ACTIVE', 'CANCELLATION_REQUESTED');
