import { seedTaxonomies } from "./taxonomy-seed";
import { adminStats } from "./stats";
import { normalizePhone } from "@/modules/auth/phone";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/modules/auth/service";
import { DomainError } from "@/modules/auth/errors";
import { contactFlags } from "@/modules/teaching/contacts";
import { queueReviewDecision } from "@/modules/notifications/outbox";
import { limit } from "@/modules/auth/rate-limit";
import { deletionDeadline } from "@/modules/users/deletion-deadline";
import { commandSchema } from "./validation";
const conflict = (message = "Запись изменилась. Обновите страницу.") =>
  new DomainError(409, message);
export async function adminCommand(headers: Headers, input: unknown) {
  const user = await requireUser(headers, ["ADMIN"]),
    c = commandSchema.parse(input);
  if (
    c.action === "review" &&
    (c.decision === "approve"
      ? c.reason !== "APPROVED_CONTENT"
      : !["CONTACTS", "INCOMPLETE", "MISLEADING", "POLICY_VIOLATION"].includes(
          c.reason,
        ))
  )
    throw new DomainError(400, "Выберите причину, соответствующую решению.");
  if (
    c.action === "user-status" &&
    (c.suspended
      ? !["POLICY_VIOLATION", "MISLEADING"].includes(c.reason)
      : c.reason !== "RESTORED")
  )
    throw new DomainError(400, "Выберите причину изменения блокировки.");
  if (
    c.action === "deletion" &&
    (c.status === "REJECTED"
      ? c.reason !== "INVALID_REQUEST"
      : !["REQUEST_REVIEW", "RETENTION_PENDING"].includes(c.reason))
  )
    throw new DomainError(400, "Выберите причину обработки запроса.");
  try {
    return await db.$transaction(
      async (tx) => {
        // Serialise administrative mutations, then use the same user/group locks as existing writers.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(28371911)`;
        const actors = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "id" FROM "User" WHERE "id"=${user.id} AND "role"='ADMIN' AND "emailVerified"=true AND "suspended"=false FOR SHARE`;
        if (!actors.length) throw new DomainError(403, "Доступ запрещён.");
        let targetId: string | undefined;
        if (c.action === "review") {
          const owner =
            c.kind === "group"
              ? await tx.group.findUnique({
                  where: { id: c.id },
                  select: { teacherId: true },
                })
              : { teacherId: c.id };
          if (!owner) throw new DomainError(404, "Запись не найдена.");
          const teachers = await tx.$queryRaw<
            { emailVerified: boolean; suspended: boolean }[]
          >`SELECT "emailVerified","suspended" FROM "User" WHERE "id"=${owner.teacherId} AND "role"='TEACHER' FOR SHARE`;
          if (
            !teachers[0] ||
            teachers[0].suspended ||
            !teachers[0].emailVerified
          )
            throw conflict(
              "Преподаватель заблокирован или не подтвердил email.",
            );
          if (c.kind === "group") {
            await tx.$queryRaw`SELECT "id" FROM "Group" WHERE "id"=${c.id} FOR UPDATE`;
            const g = await tx.group.findUniqueOrThrow({ where: { id: c.id } });
            const r = await tx.groupRevision.findFirst({
              where: {
                id: c.revisionId,
                groupId: g.id,
                status: "PENDING_REVIEW",
              },
            });
            if (g.version !== c.version || !r || g.status === "ARCHIVED")
              throw conflict();
            const flags = contactFlags(
              r.title,
              r.description,
              r.venue || "",
              r.teachingLanguage,
            );
            if (c.decision === "approve") {
              if (flags.length)
                throw conflict(
                  "Найдены контакты или ссылки. Отклоните редакцию для исправления.",
                );
              if (g.isDemo)
                throw conflict("Демо нельзя превратить в реальную публикацию.");
              const count = await tx.enrollment.count({
                where: {
                  relationship: { groupId: g.id },
                  status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] },
                },
              });
              if (
                (r.proposedCapacity ?? g.capacity) <
                count + g.externallyOccupiedSeats
              )
                throw conflict("Вместимость меньше числа занятых мест.");
            }
            await tx.groupRevision.update({
              where: { id: r.id },
              data: {
                status: c.decision === "approve" ? "APPROVED" : "REJECTED",
                approvedAt: c.decision === "approve" ? new Date() : null,
                contactFlags: flags,
                contactReviewRequired: flags.length > 0,
              },
            });
            await tx.group.update({
              where: { id: g.id },
              data: {
                version: { increment: 1 },
                ...(c.decision === "approve"
                  ? {
                      publishedRevisionId: r.id,
                      publishedAt: g.publishedAt ?? new Date(),
                      capacity: r.proposedCapacity ?? g.capacity,
                      status: g.status === "PAUSED" ? "PAUSED" : "PUBLISHED",
                    }
                  : !g.publishedRevisionId
                    ? { status: "REJECTED" }
                    : {}),
              },
            });
            const profile = await tx.teacherProfile.findUnique({
              where: { userId: owner.teacherId },
              select: { publishedRevisionId: true },
            });
            await queueReviewDecision(tx, owner.teacherId, {
              approved: c.decision === "approve",
              reason: c.reason,
              group: { id: g.id, slug: g.slug, title: r.title },
              visible:
                !!profile?.publishedRevisionId &&
                (c.decision === "approve"
                  ? g.status !== "PAUSED"
                  : g.status === "PUBLISHED"),
            });
          } else {
            await tx.$queryRaw`SELECT "userId" FROM "TeacherProfile" WHERE "userId"=${c.id} FOR UPDATE`;
            const p = await tx.teacherProfile.findUnique({
              where: { userId: c.id },
            });
            const r = await tx.teacherProfileRevision.findFirst({
              where: {
                id: c.revisionId,
                profileId: c.id,
                status: "PENDING_REVIEW",
              },
            });
            if (!p || !r || p.version !== c.version) throw conflict();
            const flags = contactFlags(r.displayName, r.biography);
            if (c.decision === "approve" && (flags.length || p.isDemo))
              throw conflict("Публикация с контактами или demo запрещена.");
            await tx.teacherProfileRevision.update({
              where: { id: r.id },
              data: {
                status: c.decision === "approve" ? "APPROVED" : "REJECTED",
                approvedAt: c.decision === "approve" ? new Date() : null,
                contactFlags: flags,
                contactReviewRequired: flags.length > 0,
              },
            });
            await tx.teacherProfile.update({
              where: { userId: p.userId },
              data: {
                version: { increment: 1 },
                ...(c.decision === "approve"
                  ? { publishedRevisionId: r.id, displayName: r.displayName }
                  : {}),
              },
            });
            // Одобренное публичное имя — имя аккаунта: меню, заявки, панель.
            if (c.decision === "approve")
              await tx.user.update({
                where: { id: p.userId },
                data: { name: r.displayName },
              });
            await queueReviewDecision(tx, p.userId, {
              approved: c.decision === "approve",
              reason: c.reason,
              group: null,
              visible:
                (await tx.group.count({
                  where: { teacherId: p.userId, status: "PUBLISHED" },
                })) > 0,
            });
          }
          targetId = c.revisionId;
        } else if (c.action === "user-status") {
          await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${c.id} FOR UPDATE`;
          const target = await tx.user.findUnique({ where: { id: c.id } });
          if (!target) throw new DomainError(404, "Пользователь не найден.");
          if (target.role === "ADMIN")
            throw new DomainError(
              403,
              "Изменение блокировки ADMIN через панель запрещено.",
            );
          if (target.updatedAt.toISOString() !== c.expectedUpdatedAt)
            throw conflict();
          await tx.user.update({
            where: { id: c.id },
            data: { suspended: c.suspended },
          });
          if (c.suspended) {
            await tx.session.deleteMany({ where: { userId: c.id } });
            await tx.actionToken.deleteMany({ where: { userId: c.id } });
          }
          targetId = c.id;
        } else if (c.action === "deletion") {
          await tx.$queryRaw`SELECT "id" FROM "AccountDeletionRequest" WHERE "id"=${c.id} FOR UPDATE`;
          const r = await tx.accountDeletionRequest.findUnique({
            where: { id: c.id },
          });
          if (!r) throw new DomainError(404, "Запрос не найден.");
          if (
            r.updatedAt.toISOString() !== c.expectedUpdatedAt ||
            r.status === "COMPLETED"
          )
            throw conflict();
          if (
            (c.status === "PENDING" && r.status !== "REJECTED") ||
            (c.status !== "PENDING" &&
              !["PENDING", "PROCESSING"].includes(r.status))
          )
            throw conflict("Недопустимый переход запроса.");
          await tx.accountDeletionRequest.update({
            where: { id: r.id },
            data: { status: c.status },
          });
          targetId = r.id;
        } else if (c.action === "level-suggestion") {
          await tx.$queryRaw`SELECT "id" FROM "TaxonomySuggestion" WHERE "id"=${c.id} FOR UPDATE`;
          const suggestion = await tx.taxonomySuggestion.findUnique({
            where: { id: c.id },
          });
          if (!suggestion || suggestion.status !== "PENDING") throw conflict();
          if (c.decision === "approve") {
            // Serialize approvals with identical names, including concurrent requests.
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${suggestion.normalizedName}))::text`;
            if (contactFlags(suggestion.name).length)
              throw new DomainError(400, "Контакты в справочниках запрещены.");
            const existing = await tx.educationLevel.findFirst({
              where: { name: { equals: suggestion.name, mode: "insensitive" } },
            });
            if (!existing)
              await tx.educationLevel.create({
                data: { name: suggestion.name, slug: `level-${randomUUID()}` },
              });
          }
          await tx.taxonomySuggestion.update({
            where: { id: c.id },
            data: {
              status: c.decision === "approve" ? "APPROVED" : "REJECTED",
              decidedAt: new Date(),
            },
          });
          targetId = c.id;
        } else if (c.action === "seed-taxonomies") {
          await seedTaxonomies(tx);
        } else {
          // Identifier is a closed Zod enum, never arbitrary client SQL.
          const table = Prisma.raw('"' + c.kind + '"');
          if (c.id) {
            const rows = await tx.$queryRaw<
              { name: string; description?: string; categoryId?: string }[]
            >(Prisma.sql`SELECT * FROM ${table} WHERE "id"=${c.id} FOR UPDATE`);
            if (!rows.length) throw new DomainError(404, "Запись не найдена.");
            if (
              rows[0]!.name !== c.expectedName ||
              (rows[0]!.description || "") !== c.expectedDescription ||
              (rows[0]!.categoryId || "") !== c.expectedCategoryId
            )
              throw conflict();
          }
          if (c.action === "taxonomy-delete")
            await tx.$executeRaw(
              Prisma.sql`DELETE FROM ${table} WHERE "id"=${c.id}`,
            );
          else {
            if (contactFlags(c.name, c.description).length)
              throw new DomainError(400, "Контакты в справочниках запрещены.");
            if (
              ["Subject", "City"].includes(c.kind) &&
              c.description.length < 40
            )
              throw new DomainError(
                400,
                "Описание должно содержать минимум 40 символов.",
              );
            if (c.kind === "Subject" && !c.categoryId)
              throw new DomainError(400, "Выберите категорию.");
            const extra =
              c.kind === "Subject"
                ? Prisma.sql`, "description"=${c.description},"categoryId"=${c.categoryId}`
                : c.kind === "City"
                  ? Prisma.sql`, "description"=${c.description}`
                  : Prisma.empty;
            if (c.id)
              await tx.$executeRaw(
                Prisma.sql`UPDATE ${table} SET "name"=${c.name}${extra} WHERE "id"=${c.id}`,
              );
            else {
              const id = randomUUID();
              const columns =
                c.kind === "Subject"
                  ? Prisma.sql`,"description","categoryId"`
                  : c.kind === "City"
                    ? Prisma.sql`,"description"`
                    : Prisma.empty;
              const values =
                c.kind === "Subject"
                  ? Prisma.sql`,${c.description},${c.categoryId}`
                  : c.kind === "City"
                    ? Prisma.sql`,${c.description}`
                    : Prisma.empty;
              await tx.$executeRaw(
                Prisma.sql`INSERT INTO ${table} ("id","slug","name"${columns}) VALUES (${id},${c.slug},${c.name}${values})`,
              );
              targetId = id;
            }
          }
          targetId ??= c.id;
        }
        const suffix = "reason" in c ? `.${c.reason}` : "";
        await tx.auditEvent.create({
          data: {
            actorId: user.id,
            targetId,
            action: `admin.${c.action}${"kind" in c ? "." + c.kind : ""}${"decision" in c ? "." + c.decision : ""}${"status" in c ? "." + c.status : ""}${"suspended" in c ? "." + String(c.suspended) : ""}${suffix}`,
          },
        });
        return { id: targetId };
      },
      { timeout: 15000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2003", "P2010", "P2034"].includes(error.code)
    )
      throw conflict(
        "Операция конфликтует с существующими или связанными данными. Обновите страницу.",
      );
    throw error;
  }
}
/** Статистика: только администратор (как и остальные разделы). */
export async function adminStatsData(headers: Headers) {
  await requireUser(headers, ["ADMIN"]);
  return adminStats();
}
export async function adminData(
  headers: Headers,
  section: string,
  page = 1,
  search = "",
) {
  const viewer = await requireUser(headers, ["ADMIN"]);
  const skip = (page - 1) * 20,
    take = 20;
  if (section === "groups")
    return {
      kind: "groups" as const,
      items: await db.group.findMany({
        where: { revisions: { some: { status: "PENDING_REVIEW" } } },
        include: {
          revisions: {
            where: { status: "PENDING_REVIEW" },
            include: {
              subject: true,
              city: true,
              level: true,
              exam: true,
              examComponent: { include: { component: true } },
              schedule: true,
            },
          },
          publishedRevision: {
            include: {
              subject: true,
              city: true,
              level: true,
              exam: true,
              examComponent: { include: { component: true } },
              schedule: true,
            },
          },
          teacher: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "asc" },
        skip,
        take,
      }),
    };
  if (section === "profiles")
    return {
      kind: "profiles" as const,
      items: await db.teacherProfile.findMany({
        where: { revisions: { some: { status: "PENDING_REVIEW" } } },
        include: {
          revisions: { where: { status: "PENDING_REVIEW" } },
          publishedRevision: true,
        },
        orderBy: { userId: "asc" },
        skip,
        take,
      }),
    };
  if (section === "users") {
    await limit("admin-user-search", viewer.id, 120, 60);
    const term = search.trim().slice(0, 100);
    return {
      kind: "users" as const,
      items: await db.user.findMany({
        where: term
          ? {
              OR: [
                { name: { contains: term, mode: "insensitive" } },
                { email: { contains: term, mode: "insensitive" } },
                // Поиск гостя (заявка без регистрации) по телефону.
                ...(normalizePhone(term)
                  ? [{ phone: normalizePhone(term)! }]
                  : []),
                { id: term },
              ],
            }
          : {},
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          suspended: true,
          emailVerified: true,
          guest: true,
          phone: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        skip,
        take,
      }),
    };
  }
  if (section === "deletions")
    return {
      kind: "deletions" as const,
      items: (
        await db.accountDeletionRequest.findMany({
          include: { user: { select: { id: true, email: true, role: true } } },
          // PENDING and PROCESSING come first (enum order), the oldest on top.
          orderBy: [{ status: "asc" }, { createdAt: "asc" }],
          skip,
          take,
        })
      ).map((r) => {
        const deadline = deletionDeadline(r.createdAt);
        return { ...r, deadline, overdue: deadline < new Date() };
      }),
      policies: await db.retentionPolicy.findMany(),
    };
  if (section === "audit")
    return {
      kind: "audit" as const,
      items: await db.auditEvent.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      }),
    };
  return {
    kind: "taxonomy" as const,
    categories: await db.category.findMany({ orderBy: { name: "asc" } }),
    subjects: await db.subject.findMany({ orderBy: { name: "asc" } }),
    cities: await db.city.findMany({ orderBy: { name: "asc" } }),
    levels: await db.educationLevel.findMany({ orderBy: { name: "asc" } }),
    exams: await db.examType.findMany({ orderBy: { name: "asc" } }),
    suggestions: await db.taxonomySuggestion.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
  };
}
