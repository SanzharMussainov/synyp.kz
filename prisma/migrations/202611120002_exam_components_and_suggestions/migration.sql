CREATE TABLE "ExamComponent" (
 "id" TEXT PRIMARY KEY,
 "slug" TEXT NOT NULL UNIQUE,
 "name" TEXT NOT NULL,
 "subjectId" TEXT NOT NULL REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "ExamComponentLink" (
 "examId" TEXT NOT NULL REFERENCES "ExamType"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "componentId" TEXT NOT NULL REFERENCES "ExamComponent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "sourceUrl" TEXT NOT NULL,
 "specification" TEXT NOT NULL,
 "checkedAt" TIMESTAMPTZ(3) NOT NULL,
 PRIMARY KEY ("examId","componentId")
);
ALTER TABLE "GroupRevision" ADD COLUMN "examComponentId" TEXT;
ALTER TABLE "GroupRevision" ADD CONSTRAINT "GroupRevision_examId_examComponentId_fkey"
 FOREIGN KEY ("examId","examComponentId") REFERENCES "ExamComponentLink"("examId","componentId") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "GroupRevision" ADD CONSTRAINT "group_component_requires_exam" CHECK ("examComponentId" IS NULL OR "examId" IS NOT NULL);
CREATE TABLE "TaxonomySuggestion" (
 "id" TEXT PRIMARY KEY,
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "name" TEXT NOT NULL,
 "normalizedName" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPROVED','REJECTED')),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "decidedAt" TIMESTAMPTZ(3),
 UNIQUE ("userId","normalizedName")
);
CREATE INDEX "TaxonomySuggestion_status_createdAt_idx" ON "TaxonomySuggestion"("status","createdAt");
