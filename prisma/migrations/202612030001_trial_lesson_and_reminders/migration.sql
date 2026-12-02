-- Growth features (owner decision of 3 December 2026):
--  * GroupRevision."trialLesson": the teacher offers the first lesson free of charge. It is
--    a condition of the group like the price, so it lives on the revision and passes the
--    same moderation; the catalog shows and filters it. A free lesson has no payment, so
--    it never enters the commission (only paid lessons count).
--  * Application."teacherReminders" / "teacherRemindedAt": at most two reminders to the
--    teacher about an application left without an answer, 3 and 24 hours after it was
--    sent, at most one letter per teacher in 3 hours
--    (src/modules/applications/reminders.ts). synyp_runtime already has UPDATE on
--    "Application"; no new grants.

BEGIN;

ALTER TABLE public."GroupRevision" ADD COLUMN "trialLesson" boolean NOT NULL DEFAULT false;

ALTER TABLE public."Application"
  ADD COLUMN "teacherReminders" smallint NOT NULL DEFAULT 0,
  ADD COLUMN "teacherRemindedAt" timestamptz(3),
  ADD CONSTRAINT "Application_teacher_reminders" CHECK ("teacherReminders" BETWEEN 0 AND 2);

-- Applications already waiting when this migration runs count as reminded once: the
-- teacher gets one letter about them a day later, not a burst right after the update.
UPDATE public."Application" SET "teacherReminders" = 1, "teacherRemindedAt" = now()
WHERE "status" = 'PENDING';

COMMIT;
