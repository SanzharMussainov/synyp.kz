import { db } from "@/lib/db";
import { quietHours } from "@/modules/applications/reminders";
import { queueReviewNotice } from "@/modules/notifications/outbox";

// Letters to the administrator: groups and profiles wait for review (owner request of
// 25 December 2026). Called by the mail worker every minute, like the teacher reminders.
//  * The first submission is reported at once, the next ones at most once an hour, so a
//    teacher who submits again and again cannot fill the mailbox or use up the hourly
//    limit of the mail hosting (verification letters go through the same mailbox).
//  * While something still waits, the letter is repeated once a day.
//  * Nothing at night (22:00–08:00 in Almaty): the letter goes in the morning.
// The previous letter is found in the queue itself: the row lives until expiresAt (one
// day) and is removed by scripts/retention.ts after that.
const HOUR = 3600 * 1000;
const SUBMISSIONS = ["teaching.submit", "teaching.profile-submit"];

/** Queues due letters; returns the number of administrators notified. */
export async function queueReviewNotices(now = new Date()) {
  if (quietHours(now)) return 0;
  return db.$transaction(async (tx) => {
    // One run at a time, as in queueTeacherReminders.
    const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended('review-notices', 0)) AS locked`;
    if (!lock?.locked) return 0;
    const teacher = { emailVerified: true, suspended: false };
    const groups = await tx.group.count({
      where: {
        status: { not: "ARCHIVED" },
        isDemo: false,
        teacher,
        revisions: { some: { status: "PENDING_REVIEW" } },
      },
    });
    const profiles = await tx.teacherProfile.count({
      where: {
        isDemo: false,
        user: teacher,
        revisions: { some: { status: "PENDING_REVIEW" } },
      },
    });
    if (!groups && !profiles) return 0;
    const admins = await tx.user.findMany({
      where: { role: "ADMIN", ...teacher },
      select: { id: true, email: true },
    });
    let notified = 0;
    for (const admin of admins) {
      const last = await tx.outboxMessage.findFirst({
        where: { subjectId: admin.id },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      if (last) {
        const age = now.getTime() - last.createdAt.getTime();
        if (age < HOUR) continue;
        if (
          age < 24 * HOUR &&
          !(await tx.auditEvent.count({
            where: {
              action: { in: SUBMISSIONS },
              createdAt: { gt: last.createdAt },
            },
          }))
        )
          continue;
      }
      await queueReviewNotice(tx, admin, { groups, profiles }, now);
      notified++;
    }
    return notified;
  });
}
