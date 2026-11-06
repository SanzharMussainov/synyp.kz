import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/modules/auth/errors";

// A prepared worker operation, not an HTTP endpoint. Keep the outer transaction
// rollback-only until category-specific legal holds and backup expiry are approved.
async function scrubParent(tx: Prisma.TransactionClient, requestId: string) {
  const r = await tx.accountDeletionRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { user: true },
  });
  if (r.user.role !== "PARENT" || r.status !== "PROCESSING")
    throw new DomainError(409, "Нужен родительский запрос в обработке.");
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${r.userId} FOR UPDATE`;
  const rel = { parentId: r.userId };
  if (
    (await tx.application.count({
      where: { relationship: rel, status: "PENDING" },
    })) ||
    (await tx.enrollment.count({
      where: {
        relationship: rel,
        status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] },
      },
    }))
  )
    throw new DomainError(409, "Сначала завершите участие и заявки.");
  if (await tx.outboxMessage.count({ where: { subjectId: null } }))
    throw new DomainError(
      409,
      "Остались старые сообщения без привязки к аккаунту.",
    );
  const retainedLines = await tx.financeLine.count({
    where: { relationship: rel },
  });
  await tx.session.deleteMany({ where: { userId: r.userId } });
  await tx.actionToken.deleteMany({ where: { userId: r.userId } });
  await tx.outboxMessage.deleteMany({ where: { subjectId: r.userId } });
  await tx.account.updateMany({
    where: { userId: r.userId },
    data: {
      password: null,
      accessToken: null,
      refreshToken: null,
      idToken: null,
    },
  });
  const user = await tx.user.update({
    where: { id: r.userId },
    data: {
      email: randomUUID() + "@removed.invalid",
      emailVerified: false,
      name: "Удалённый пользователь",
      phone: null,
      image: null,
      city: null,
      suspended: true,
    },
  });
  // Remove public contributions during the rollback-only deletion rehearsal.
  // Historical text retention requires the separately approved legal policy.
  await tx.teacherContribution.updateMany({
    where: { parentId: r.userId, status: { in: ["PENDING", "APPROVED"] } },
    data: { status: "RETIRED" },
  });
  return {
    profileScrubbed:
      user.suspended && user.phone === null && !user.emailVerified,
    retainedLines,
  };
}
class Rollback extends Error {
  constructor(
    readonly preview: { profileScrubbed: boolean; retainedLines: number },
  ) {
    super("rollback rehearsal");
  }
}
export async function rehearseParentDeletion(requestId: string) {
  const u = new URL(process.env.DATABASE_URL!);
  if (
    process.env.RUN_DB_TESTS !== "1" ||
    u.hostname !== "127.0.0.1" ||
    u.port !== "5434" ||
    u.pathname !== "/synyp_test"
  )
    throw new DomainError(
      403,
      "Репетиция доступна только в изолированной тестовой базе.",
    );
  try {
    await db.$transaction(
      async (tx) => {
        throw new Rollback(await scrubParent(tx, requestId));
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (error instanceof Rollback) return error.preview;
    throw error;
  }
  throw Error("Rollback required");
}
