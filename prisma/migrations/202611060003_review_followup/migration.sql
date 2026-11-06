-- CreateTable
CREATE TABLE "ReviewReminder" (
    "teacherId" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "queuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewReminder_pkey" PRIMARY KEY ("teacherId","parentId")
);

-- CreateTable
CREATE TABLE "LessonConcern" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LessonConcern_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LessonConcern_enrollmentId_key" ON "LessonConcern"("enrollmentId");
ALTER TABLE "ReviewReminder" ADD FOREIGN KEY ("teacherId") REFERENCES "TeacherProfile"("userId"), ADD FOREIGN KEY ("parentId") REFERENCES "User"(id);
ALTER TABLE "LessonConcern" ADD FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"(id), ADD FOREIGN KEY ("reporterId") REFERENCES "User"(id);
