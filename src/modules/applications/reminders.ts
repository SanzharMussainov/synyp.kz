import { db } from "@/lib/db";
import { queueTeacherReminder } from "@/modules/notifications/outbox";

// Reminders to the teacher about applications left without an answer (owner decision of
// 3 December 2026: after a few hours, not days). Called by the mail worker every minute
// (src/app/api/internal/mail/route.ts, scripts/mail.ts).
//  * An application is due 3 hours after it was sent (first reminder) and 24 hours after
//    it was sent, at least 12 hours after the first (second and last).
//  * The letter goes to the TEACHER, at most once in 3 hours: it says how many
//    applications wait and also counts in the applications that will be due soon (older
//    than 1 hour, or older than 12 hours for the second reminder), so two applications an
//    hour apart produce one letter, not two.
//  * Nothing at night (22:00–08:00 in Almaty): the letters go in the morning.
//  * At most 20 letters per run, so verification and password emails in the same queue
//    are not held up.
export const FIRST_REMINDER_HOURS = 3;
export const SECOND_REMINDER_HOURS = 24;
const GAP_HOURS = 12;
const TEACHER_GAP_HOURS = 3;
const EARLY_FIRST_HOURS = 1;
const TEACHERS_PER_RUN = 20;
const hoursAgo = (now: Date, n: number) =>
  new Date(now.getTime() - n * 3600 * 1000);

/** Night in Almaty (UTC+5): reminders wait for 08:00. */
export function quietHours(now: Date) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Almaty",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now),
  );
  return hour >= 22 || hour < 8;
}

/** Queues due reminders; returns the number of teachers reminded. */
export async function queueTeacherReminders(now = new Date()) {
  if (quietHours(now)) return 0;
  const first = hoursAgo(now, FIRST_REMINDER_HOURS);
  const second = hoursAgo(now, SECOND_REMINDER_HOURS);
  const gap = hoursAgo(now, GAP_HOURS);
  const teacherGap = hoursAgo(now, TEACHER_GAP_HOURS);
  const earlyFirst = hoursAgo(now, EARLY_FIRST_HOURS);
  return db.$transaction(
    async (tx) => {
      // One run at a time: an overlapping run (the timer and a manual mail:send) would
      // otherwise see no letter of this run yet and remind the same teacher twice.
      const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtextextended('teacher-reminders', 0)) AS locked`;
      if (!lock?.locked) return 0;
      // Teachers with a due application and no reminder letter in the last 3 hours. Only
      // teachers who can receive the letter (as in queueTeacherReminder): applications of
      // a suspended or unverified teacher keep their reminders for later.
      const teachers = await tx.$queryRaw<{ teacherId: string }[]>`
        SELECT g."teacherId"
        FROM "Application" a
        JOIN "ParentGroupRelationship" r ON r."id" = a."relationshipId"
        JOIN "Group" g ON g."id" = r."groupId"
        JOIN "User" t ON t."id" = g."teacherId"
          AND t."role" = 'TEACHER' AND t."emailVerified" AND NOT t."suspended"
        WHERE a."status" = 'PENDING'
          AND ((a."teacherReminders" = 0 AND a."createdAt" <= ${first})
            OR (a."teacherReminders" = 1 AND a."createdAt" <= ${second}
                AND a."teacherRemindedAt" <= ${gap}))
          AND NOT EXISTS (
            SELECT 1 FROM "Application" b
            JOIN "ParentGroupRelationship" rb ON rb."id" = b."relationshipId"
            JOIN "Group" gb ON gb."id" = rb."groupId"
            WHERE gb."teacherId" = g."teacherId" AND b."teacherRemindedAt" > ${teacherGap})
        GROUP BY g."teacherId"
        ORDER BY min(a."createdAt")
        LIMIT ${TEACHERS_PER_RUN}`;
      let reminded = 0;
      for (const { teacherId } of teachers) {
        // Marks the due applications and those due soon. A concurrent run waits for
        // these row locks and then finds nothing left to mark, so it sends nothing.
        // The application's version stays: a reminder is not a change to reload for.
        const marked = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "Application" AS a
          SET "teacherReminders" = a."teacherReminders" + 1, "teacherRemindedAt" = ${now}
          FROM "ParentGroupRelationship" r
          JOIN "Group" g ON g."id" = r."groupId"
          WHERE r."id" = a."relationshipId" AND g."teacherId" = ${teacherId}
            AND a."status" = 'PENDING'
            AND ((a."teacherReminders" = 0 AND a."createdAt" <= ${earlyFirst})
              OR (a."teacherReminders" = 1 AND a."createdAt" <= ${gap}
                  AND a."teacherRemindedAt" <= ${gap}))
          RETURNING a."id"`;
        if (!marked.length) continue;
        const waiting = await tx.application.count({
          where: { status: "PENDING", relationship: { group: { teacherId } } },
        });
        await queueTeacherReminder(tx, teacherId, waiting);
        reminded++;
      }
      return reminded;
    },
    { timeout: 15000 },
  );
}
