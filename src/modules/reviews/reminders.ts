import { db } from "@/lib/db";
import { eligibleEnrollments } from "./eligibility";
import { queueReviewReminder } from "@/modules/notifications/outbox";

export async function prepareReviewReminders() {
  let cursor: string | undefined;
  let queued = 0;
  while (true) {
    const parents = await db.user.findMany({
      where: { role: "PARENT", emailVerified: true, suspended: false },
      select: { id: true },
      orderBy: { id: "asc" },
      take: 100,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!parents.length) return queued;
    for (const parent of parents) {
      for (const enrollment of await eligibleEnrollments(parent.id)) {
        if (enrollment.opens > new Date()) continue;
        queued += await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "userId" FROM "TeacherProfile" WHERE "userId"=${enrollment.teacherId} FOR UPDATE`;
          if (
            await tx.teacherContribution.count({
              where: {
                parentId: parent.id,
                teacherId: enrollment.teacherId,
                kind: "REVIEW",
              },
            })
          )
            return 0;
          const inserted = await tx.reviewReminder.createMany({
            data: [{ parentId: parent.id, teacherId: enrollment.teacherId }],
            skipDuplicates: true,
          });
          if (!inserted.count) return 0;
          await queueReviewReminder(tx, parent.id);
          return 1;
        });
      }
    }
    cursor = parents.at(-1)!.id;
  }
}
