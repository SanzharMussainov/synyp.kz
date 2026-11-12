-- Scheduling metadata only. Existing enrollments retain NULL. The commission
-- journal, paid lessons, relationship terms and issued statements are unchanged.
ALTER TABLE "Enrollment" ADD COLUMN "plannedFirstLessonDate" DATE;
