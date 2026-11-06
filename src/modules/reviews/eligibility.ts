import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { reviewOpensAt } from "./policy";

export async function eligibleEnrollments(
  parentId: string,
  tx: Prisma.TransactionClient = db,
) {
  const rows = await tx.enrollment.findMany({
    where: { relationship: { parentId }, application: { status: "APPROVED" } },
    select: {
      id: true,
      startedAt: true,
      relationship: {
        select: {
          group: {
            select: {
              teacherId: true,
              teacher: {
                select: { teacherProfile: { select: { displayName: true } } },
              },
            },
          },
        },
      },
      lessons: {
        where: { conducted: true },
        orderBy: { localDate: "asc" },
        take: 1,
        select: { localDate: true },
      },
    },
  });
  return rows
    .map((row) => ({
      id: row.id,
      teacherId: row.relationship.group.teacherId,
      name:
        row.relationship.group.teacher.teacherProfile?.displayName ||
        "Преподаватель",
      opens: reviewOpensAt(row.startedAt, row.lessons[0]?.localDate ?? null),
    }))
    .sort(
      (a, b) =>
        a.opens.getTime() - b.opens.getTime() || a.id.localeCompare(b.id),
    );
}
