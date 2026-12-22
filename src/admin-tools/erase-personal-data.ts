// Erasing the personal data of one account or one guest parent. Used by the operator
// command scripts/erase-user.ts and by tests; the public application never imports it.
//
// It runs as synyp_migrator (works as synyp_owner): synyp_runtime has no DELETE on
// accounts and reviews and must not get it. Rows that other people's history and the
// financial ledger refer to stay, without personal data: the user row, applications,
// participation and groups. Ledger tables are not touched; their triggers refuse it anyway.
// Relative imports only: the tool runs outside the Next.js build.
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import { calculation } from "../modules/finance/statement-calculation";
import { deletionDeadline } from "../modules/users/deletion-deadline";

type Tx = Prisma.TransactionClient;
const ACTIVE = ["ACTIVE", "CANCELLATION_REQUESTED"] as const;

export class EraseRefused extends Error {
  constructor(readonly reasons: string[]) {
    super(reasons.join("\n"));
  }
}

/** What a teacher still has to settle: other people and unpaid commission depend on it. */
async function teacherBlockers(tx: Tx, teacherId: string) {
  const reasons: string[] = [];
  const own = { relationship: { group: { teacherId } } };
  const students = await tx.enrollment.count({
    where: { ...own, status: { in: [...ACTIVE] } },
  });
  if (students) reasons.push(`Не завершено участие учеников: ${students}.`);
  const waiting = await tx.application.count({
    where: { ...own, status: "PENDING" },
  });
  if (waiting) reasons.push(`Заявки без ответа: ${waiting}.`);
  const calc = await calculation(tx, teacherId);
  if (calc.events.some((e) => !e.review && e.kind !== "REVERSAL"))
    reasons.push("Есть непроверенные отметки об оплатах.");
  if (calc.lines.some((l) => l.amountTiyn !== 0n))
    reasons.push("Есть комиссия или корректировка, не вошедшая в ведомость.");
  if (calc.anchorReviews.length)
    reasons.push("Есть нерешённый пересмотр первой недели.");
  const statements = await tx.financeStatement.findMany({
    where: { teacherId },
    include: {
      actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      allocations: true,
      transfers: { include: { decision: true } },
    },
  });
  for (const s of statements) {
    if (s.transfers.some((t) => !t.decision))
      reasons.push(`Ведомость ${s.billingMonth}: перевод не проверен.`);
    if (s.actions.some((a) => a.kind === "CANCEL")) continue;
    const paid = s.allocations.reduce((v, a) => v + a.amountTiyn, 0n);
    if (s.amountTiyn > paid)
      reasons.push(`Ведомость ${s.billingMonth} не оплачена.`);
    if (s.actions.find((a) => a.kind !== "CANCEL")?.kind === "DISPUTE")
      reasons.push(`Ведомость ${s.billingMonth}: открыт спор.`);
  }
  const credits = await tx.financeCredit.findMany({
    where: { teacherId },
    include: { allocations: true, reversal: true },
  });
  const credit = credits.reduce(
    (v, c) =>
      v +
      c.amountTiyn -
      c.allocations.reduce((x, a) => x + a.amountTiyn, 0n) -
      (c.reversal?.amountTiyn ?? 0n),
    0n,
  );
  if (credit > 0n)
    reasons.push(
      "У преподавателя остался кредит (переплата): решите с ним, что с ней делать.",
    );
  return reasons;
}

/** A parent leaves on its own: waiting applications and participation are cancelled. */
async function endParentParticipation(tx: Tx, parentId: string) {
  const own = { relationship: { parentId } };
  const now = new Date();
  const waiting = await tx.application.findMany({
    where: { ...own, status: "PENDING" },
    select: { id: true },
  });
  for (const { id } of waiting) {
    await tx.application.update({
      where: { id },
      data: {
        status: "CANCELLED",
        decidedAt: now,
        version: { increment: 1 },
      },
    });
    await tx.auditEvent.create({
      data: {
        actorId: parentId,
        action: "application.cancel-pending",
        targetId: id,
      },
    });
  }
  const active = await tx.enrollment.findMany({
    where: { ...own, status: { in: [...ACTIVE] } },
    select: {
      id: true,
      applicationId: true,
      cancellationReason: true,
      relationship: { select: { groupId: true } },
    },
  });
  for (const en of active) {
    const reason = en.cancellationReason ?? "NO_LONGER_NEEDED";
    await tx.enrollment.update({
      where: { id: en.id },
      data: {
        status: "CANCELLED",
        cancellationReason: reason,
        endedAt: now,
        endedReason: reason,
        events: {
          create: { actorId: parentId, action: "CANCELLED", reason },
        },
      },
    });
    if (en.applicationId)
      await tx.application.update({
        where: { id: en.applicationId },
        data: { version: { increment: 1 } },
      });
    await tx.group.update({
      where: { id: en.relationship.groupId },
      data: { version: { increment: 1 } },
    });
    await tx.auditEvent.create({
      data: {
        actorId: parentId,
        action: "application.confirm-cancellation",
        targetId: en.id,
      },
    });
  }
  return { cancelledApplications: waiting.length, endedLessons: active.length };
}

async function deleteContributions(
  tx: Tx,
  where: Prisma.TeacherContributionWhereInput,
) {
  await tx.contributionComplaint.deleteMany({ where: { contribution: where } });
  return (await tx.teacherContribution.deleteMany({ where })).count;
}

async function eraseTeacherProfile(tx: Tx, teacherId: string) {
  const photos = await tx.teacherContribution.findMany({
    where: { teacherId, fileKey: { not: null } },
    select: { fileKey: true },
  });
  // Photos, replies and the reviews about the teacher: the profile page is gone too.
  await deleteContributions(tx, { teacherId });
  await tx.group.updateMany({
    where: { teacherId },
    data: {
      status: "ARCHIVED",
      slug: null,
      publishedRevisionId: null,
      version: { increment: 1 },
    },
  });
  await tx.groupRevision.updateMany({
    where: { group: { teacherId } },
    data: {
      title: "Группа удалена",
      description: "",
      venue: null,
      contactFlags: [],
    },
  });
  await tx.teacherProfile.updateMany({
    where: { userId: teacherId },
    data: {
      displayName: "Удалённый преподаватель",
      slug: null,
      publishedRevisionId: null,
      version: { increment: 1 },
    },
  });
  await tx.teacherProfileRevision.updateMany({
    where: { profileId: teacherId },
    data: {
      displayName: "Удалённый преподаватель",
      biography: "",
      contactFlags: [],
    },
  });
  return photos.map((p) => p.fileKey!);
}

async function eraseUserRow(
  tx: Tx,
  user: { id: string; email: string; role: string },
) {
  const userId = user.id;
  await tx.session.deleteMany({ where: { userId } });
  await tx.actionToken.deleteMany({ where: { userId } });
  await tx.account.deleteMany({ where: { userId } });
  await tx.outboxMessage.deleteMany({ where: { subjectId: userId } });
  await tx.verification.deleteMany({
    where: { identifier: { contains: user.email } },
  });
  await tx.contributionComplaint.deleteMany({ where: { reporterId: userId } });
  await tx.user.update({
    where: { id: userId },
    data: {
      email: `${randomUUID()}@removed.invalid`,
      emailVerified: false,
      name:
        user.role === "TEACHER"
          ? "Удалённый преподаватель"
          : "Удалённый пользователь",
      phone: null,
      image: null,
      city: null,
      suspended: true,
    },
  });
  await tx.auditEvent.create({
    data: { targetId: userId, action: "USER_DATA_ERASED" },
  });
}

const serializable = {
  isolationLevel: "Serializable",
  timeout: 30000,
} as const;

/** Open requests, oldest first, with everything the operator needs to decide. */
export async function listEraseRequests(db: PrismaClient) {
  const rows = await db.accountDeletionRequest.findMany({
    where: { status: { in: ["PENDING", "PROCESSING"] } },
    include: { user: { select: { id: true, email: true, role: true } } },
    orderBy: { createdAt: "asc" },
  });
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      status: r.status,
      email: r.user.email,
      role: r.user.role,
      deadline: deletionDeadline(r.createdAt),
      blockers:
        r.user.role === "TEACHER"
          ? await db.$transaction((tx) => teacherBlockers(tx, r.user.id), {
              timeout: 30000,
            })
          : [],
    })),
  );
}

/** Executes one accepted request. Returned photo files are removed after the commit. */
export async function eraseAccount(
  db: PrismaClient,
  requestId: string,
  removePhoto?: (fileKey: string) => Promise<void>,
) {
  const result = await db.$transaction(async (tx) => {
    const request = await tx.accountDeletionRequest.findUnique({
      where: { id: requestId },
      include: { user: true },
    });
    if (!request) throw new EraseRefused(["Запрос не найден."]);
    const { user } = request;
    if (request.status !== "PROCESSING")
      throw new EraseRefused([
        "Сначала примите запрос в обработку в панели администратора.",
      ]);
    if (user.role === "ADMIN")
      throw new EraseRefused(["Аккаунт администратора так не удаляется."]);
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${user.id} FOR UPDATE`;
    let photos: string[] = [];
    let ended = { cancelledApplications: 0, endedLessons: 0 };
    if (user.role === "TEACHER") {
      const reasons = await teacherBlockers(tx, user.id);
      if (reasons.length) throw new EraseRefused(reasons);
      photos = await eraseTeacherProfile(tx, user.id);
      // Nothing is committed yet, so a photo without a reachable folder stops here.
      if (photos.length && !removePhoto)
        throw new EraseRefused([
          "У преподавателя есть фотография: задайте SYNYP_AVATAR_ROOT.",
        ]);
    } else {
      ended = await endParentParticipation(tx, user.id);
      await deleteContributions(tx, { parentId: user.id });
    }
    await eraseUserRow(tx, user);
    await tx.accountDeletionRequest.update({
      where: { id: request.id },
      data: { status: "COMPLETED" },
    });
    return { userId: user.id, photos, ...ended };
  }, serializable);
  let photosLeft = 0;
  for (const key of result.photos)
    await removePhoto!(key).catch(() => {
      photosLeft++;
    });
  return { ...result, photosLeft };
}

/** The guest parent of one normalized phone, with its applications; null if there is none. */
export async function findGuest(db: PrismaClient, phone: string) {
  return db.user.findFirst({
    where: { guest: true, phone },
    select: {
      id: true,
      relationships: {
        select: {
          applications: {
            select: {
              guestName: true,
              createdAt: true,
              status: true,
              revision: { select: { title: true } },
            },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });
}

export async function eraseGuest(db: PrismaClient, guestId: string) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: guestId, guest: true },
    });
    if (!user) throw new EraseRefused(["Заявок с таким телефоном нет."]);
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${user.id} FOR UPDATE`;
    const ended = await endParentParticipation(tx, user.id);
    await tx.application.updateMany({
      where: { relationship: { parentId: user.id } },
      data: { guestName: null },
    });
    await eraseUserRow(tx, user);
    return { userId: user.id, ...ended };
  }, serializable);
}
