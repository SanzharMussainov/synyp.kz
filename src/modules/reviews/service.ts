import { db } from "@/lib/db";
import { requireUser } from "@/modules/auth/service";
import { DomainError } from "@/modules/auth/errors";
import { limit } from "@/modules/auth/rate-limit";
import { settings } from "@/modules/auth/settings";
import { reviewDraft, teacherReply } from "./policy";
import { files, cleanAvatarFiles } from "./avatar-files";
import { eligibleEnrollments } from "./eligibility";
import { reasons } from "./presentation";
import { z } from "zod";
import type { ContributionKind, Prisma } from "@/generated/prisma/client";

export { files } from "./avatar-files";
export { eligibleEnrollments } from "./eligibility";
export { reasons } from "./presentation";
const denied = () => new DomainError(403, "Действие недоступно.");
const conflict = () =>
  new DomainError(409, "Редакция уже обработана. Обновите страницу.");
type Tx = Prisma.TransactionClient;

async function lockTeacher(tx: Tx, teacherId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(709381)::text`;
  const found = await tx.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM "TeacherProfile" WHERE "userId"=${teacherId} FOR UPDATE`;
  if (!found.length) throw new DomainError(404, "Профиль не найден.");
}
async function checkActor(tx: Tx, id: string, role: string) {
  const rows = await tx.$queryRaw<
    { role: string; suspended: boolean; emailVerified: boolean }[]
  >`
    SELECT role,suspended,"emailVerified" FROM "User" WHERE id=${id} FOR SHARE`;
  if (
    !rows[0] ||
    rows[0].role !== role ||
    rows[0].suspended ||
    !rows[0].emailVerified
  )
    throw denied();
}
export async function contribute(headers: Headers, data: FormData) {
  if (headers.get("origin") !== settings().origin) throw denied();
  const get = (name: string) => String(data.get(name) ?? "");
  const action = get("action");
  const user = await requireUser(headers);
  await limit(
    "contribution-" + user.role,
    user.id,
    user.role === "ADMIN" ? 100 : 30,
    900,
  );

  if (action === "lesson-concern") {
    if (user.role !== "PARENT") throw denied();
    await db.$transaction(async (tx) => {
      await checkActor(tx, user.id, "PARENT");
      const enrollment = await tx.enrollment.findFirst({
        where: {
          id: get("id"),
          relationship: { parentId: user.id },
          application: { status: "APPROVED" },
        },
      });
      if (!enrollment) throw denied();
      await tx.lessonConcern.createMany({
        data: [{ enrollmentId: enrollment.id, reporterId: user.id }],
        skipDuplicates: true,
      });
    });
    return;
  }
  if (action === "resolve-lesson-concern") {
    if (user.role !== "ADMIN") throw denied();
    await db.$transaction(async (tx) => {
      await checkActor(tx, user.id, "ADMIN");
      const result = await tx.lessonConcern.updateMany({
        where: { id: get("id"), resolvedAt: null },
        data: { resolvedAt: new Date() },
      });
      if (result.count)
        await tx.auditEvent.create({
          data: {
            actorId: user.id,
            targetId: get("id"),
            action: "LESSON_CONCERN_RESOLVED",
          },
        });
    });
    return;
  }

  if (action === "complain") {
    if (
      user.role === "ADMIN" ||
      !reasons.some((reason) => reason === get("reason"))
    )
      throw denied();
    await db.$transaction(async (tx) => {
      await checkActor(tx, user.id, user.role);
      const target = await tx.teacherContribution.findFirst({
        where: {
          id: get("id"),
          status: "APPROVED",
          kind: { in: ["REVIEW", "REPLY"] },
        },
      });
      if (!target) throw denied();
      const existing = await tx.contributionComplaint.findUnique({
        where: {
          contributionId_reporterId: {
            contributionId: target.id,
            reporterId: user.id,
          },
        },
      });
      if (!existing) {
        // ON CONFLICT handles simultaneous reports without changing the first report.
        await tx.contributionComplaint.createMany({
          data: [
            {
              contributionId: target.id,
              reporterId: user.id,
              reason: get("reason"),
            },
          ],
          skipDuplicates: true,
        });
      }
    });
    return;
  }
  if (action === "resolve") {
    if (user.role !== "ADMIN") throw denied();
    await db.$transaction(async (tx) => {
      await checkActor(tx, user.id, "ADMIN");
      const result = await tx.contributionComplaint.updateMany({
        where: { id: get("id"), resolvedAt: null },
        data: { resolvedAt: new Date() },
      });
      if (result.count)
        await tx.auditEvent.create({
          data: {
            actorId: user.id,
            targetId: get("id"),
            action: "CONTRIBUTION_COMPLAINT_RESOLVED",
          },
        });
    });
    return;
  }

  const decision = ["approve", "reject", "hide"].includes(action);
  const creating = ["upload", "review", "reply"].includes(action);
  const requestId = creating ? z.uuid().parse(get("requestId")) : "";
  let teacherId = user.id;
  let parentId: string | null = null;
  let enrollmentId: string | null = null;
  let kind: ContributionKind = "AVATAR";
  let stars: number | null = null,
    body: string | null = null,
    author: string | null = null;

  if (decision || action === "reply") {
    if (user.role !== (decision ? "ADMIN" : "TEACHER")) throw denied();
    const target = await db.teacherContribution.findUnique({
      where: { id: get("id") },
    });
    if (!target) throw denied();
    teacherId = target.teacherId;
    parentId = target.parentId;
    kind = target.kind;
    if (action === "reply") {
      if (
        target.teacherId !== user.id ||
        target.kind !== "REVIEW" ||
        target.status !== "APPROVED"
      )
        throw denied();
      kind = "REPLY";
      body = teacherReply.parse(get("text"));
    } else if (
      action !== "approve" &&
      !reasons.some((reason) => reason === get("reason"))
    )
      throw denied();
  } else if (action === "review") {
    if (user.role !== "PARENT") throw denied();
    const enrollment = (await eligibleEnrollments(user.id)).find(
      (row) => row.id === get("enrollmentId"),
    );
    if (!enrollment || enrollment.opens > new Date()) throw denied();
    const draft = reviewDraft.parse({
      stars: Number(get("stars")),
      text: get("text"),
      lessonConfirmed: get("lessonConfirmed") === "on",
      author: get("author"),
    });
    kind = "REVIEW";
    teacherId = enrollment.teacherId;
    parentId = user.id;
    enrollmentId = enrollment.id;
    stars = draft.stars;
    body = draft.text;
    author = draft.author;
  } else if (action === "upload" || action === "remove") {
    if (user.role !== "TEACHER") throw denied();
    if (action === "remove") {
      const target = await db.teacherContribution.findUnique({
        where: { id: get("id") },
      });
      if (!target || target.teacherId !== user.id || target.kind !== "AVATAR")
        throw conflict();
    }
  } else throw denied();

  await db.$transaction(
    async (tx) => {
      await lockTeacher(tx, teacherId);
      await checkActor(tx, user.id, user.role);
      const scope = { teacherId, parentId, kind };
      if (creating) {
        const previous = await tx.teacherContribution.findUnique({
          where: { id: requestId },
        });
        if (previous) {
          if (
            previous.teacherId !== teacherId ||
            previous.parentId !== parentId ||
            previous.kind !== kind
          )
            throw conflict();
          return;
        }
      }
      const pending = await tx.teacherContribution.findFirst({
        where: { ...scope, status: "PENDING" },
      });
      const live = await tx.teacherContribution.findFirst({
        where: { ...scope, status: "APPROVED" },
      });
      const retire = async (row: typeof live) => {
        if (row)
          await tx.teacherContribution.update({
            where: { id: row.id },
            data: { status: "RETIRED" },
          });
      };
      let targetId = get("id");
      if (decision) {
        const target = action === "hide" ? live : pending;
        if (!target || target.id !== targetId) {
          const previous = await tx.teacherContribution.findUnique({
            where: { id: targetId },
          });
          const expected =
            action === "approve"
              ? "APPROVED"
              : action === "reject"
                ? "REJECTED"
                : "RETIRED";
          if (previous?.status === expected) return;
          throw conflict();
        }
        if (action === "approve") {
          if (
            kind === "REPLY" &&
            !(await tx.teacherContribution.count({
              where: {
                teacherId,
                parentId,
                kind: "REVIEW",
                status: "APPROVED",
              },
            }))
          )
            throw conflict();
          if (target.fileKey) await files().promote(target.fileKey);
          await retire(live);
        }
        await tx.teacherContribution.update({
          where: { id: target.id },
          data: {
            status:
              action === "approve"
                ? "APPROVED"
                : action === "hide"
                  ? "RETIRED"
                  : "REJECTED",
            reason: action === "approve" ? null : get("reason"),
            decidedAt: new Date(),
          },
        });
      } else if (action === "remove") {
        if ((pending || live)?.id !== targetId) {
          if (!pending && !live) return;
          throw conflict();
        }
        await retire(pending);
        await retire(live);
      } else {
        if (action === "review") {
          const enrollment = (await eligibleEnrollments(user.id, tx)).find(
            (row) => row.id === enrollmentId,
          );
          if (
            !enrollment ||
            enrollment.teacherId !== teacherId ||
            enrollment.opens > new Date()
          )
            throw denied();
        }
        if (
          action === "reply" &&
          !(await tx.teacherContribution.count({
            where: {
              id: get("id"),
              status: "APPROVED",
              teacherId,
              kind: "REVIEW",
            },
          }))
        )
          throw denied();
        let fileKey: string | null = null;
        if (action === "upload") {
          await limit("avatar-daily", user.id, 20, 86400);
          const photo = data.get("photo");
          if (!(photo instanceof File) || photo.size > 5242880)
            throw new DomainError(400, "Выберите фотографию до 5 МБ.");
          fileKey = await files().stage(
            Buffer.from(await photo.arrayBuffer()),
            photo.type,
          );
        }
        await retire(pending);
        const row = await tx.teacherContribution.create({
          data: {
            id: requestId,
            ...scope,
            enrollmentId,
            fileKey,
            stars,
            body,
            author,
          },
        });
        targetId = row.id;
      }
      await tx.auditEvent.create({
        data: {
          actorId: user.id,
          targetId,
          action: "CONTRIBUTION_" + action.toUpperCase(),
        },
      });
    },
    { timeout: 20000 },
  );
  if (kind === "AVATAR") {
    // Database publication has committed. Cleanup failure must not turn success into a retry.
    await cleanAvatarFiles().catch(() => {
      console.warn("Avatar cleanup deferred; run avatars:cleanup.");
    });
  }
}
