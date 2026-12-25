import { queueApplicationUpdate } from "@/modules/notifications/outbox";
import { levelOrder } from "@/modules/catalog/presentation";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/modules/auth/service";
import { DomainError } from "@/modules/auth/errors";
import { publicCte } from "@/modules/catalog/service";
import { publicText } from "@/modules/catalog/public-text";
import { applicationCommandSchema } from "./validation";
export const CONTACT_SHARING_VERSION = "2026-11-03-active-participation-v1";
const conflict = (message = "Заявка изменилась. Обновите страницу.") =>
  new DomainError(409, message);
const roles = ["PARENT", "TEACHER"] as const;
// A guest parent (no account, name and phone only) passes only where allowGuest is set:
// the teacher approving its application. Guests never act themselves.
async function actor(
  tx: Prisma.TransactionClient,
  id: string,
  role: string,
  allowGuest = false,
) {
  const rows = await tx.$queryRaw<
    {
      role: string;
      emailVerified: boolean;
      suspended: boolean;
      guest: boolean;
    }[]
  >`SELECT "role","emailVerified","suspended","guest" FROM "User" WHERE "id"=${id} FOR SHARE`;
  const user = rows[0];
  if (
    !user ||
    user.role !== role ||
    user.suspended ||
    (user.guest ? !allowGuest : !user.emailVerified)
  )
    throw new DomainError(403, "Доступ запрещён.");
}
async function eligible(tx: Prisma.TransactionClient, groupId: string) {
  const rows = await tx.$queryRaw<
    { id: string; revisionId: string; availableSeats: number }[]
  >(
    Prisma.sql`${publicCte(true)} SELECT "id","revisionId","availableSeats" FROM public_groups WHERE "id"=${groupId}`,
  );
  return rows[0] ?? null;
}
async function lockGroup(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Group" WHERE "id"=${id} FOR UPDATE`;
}
const include = {
  relationship: { include: { group: true } },
  enrollment: true,
  revision: { select: { title: true } },
} as const;
import { hasContactPhone } from "@/modules/auth/phone";
export async function applicationCommand(headers: Headers, input: unknown) {
  const user = await requireUser(headers, [...roles]);
  const c = applicationCommandSchema.parse(input);
  const parentAction =
    c.action === "apply" ||
    c.action === "cancel-pending" ||
    c.action === "request-cancellation";
  if (user.role !== (parentAction ? "PARENT" : "TEACHER"))
    throw new DomainError(403, "Недостаточно прав доступа.");
  return db.$transaction(async (tx) => {
    await actor(tx, user.id, user.role);
    if (c.action === "apply") {
      const contact = await tx.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { phone: true },
      });
      if (!hasContactPhone(contact.phone))
        throw new DomainError(
          400,
          "Добавьте свой контактный телефон в личных данных перед подачей заявки.",
        );
      return createApplication(tx, user.id, c);
    }
    return decide(tx, user, c, parentAction);
  });
}
type ApplyInput = {
  groupId: string;
  revisionId: string;
  requestId: string;
  educationLevelId: string;
};
/**
 * The group takes an application on these terms: it is open, the revision is the
 * published one, a seat is free and the level exists. Nothing here depends on who
 * applies, so the guest form runs it before any check of the phone (guest.ts).
 */
export async function checkApplicationTarget(
  tx: Prisma.TransactionClient,
  c: ApplyInput,
) {
  await lockGroup(tx, c.groupId);
  const group = await eligible(tx, c.groupId);
  if (!group) throw new DomainError(404, "Группа недоступна для заявок.");
  if (group.revisionId !== c.revisionId)
    throw conflict("Условия группы изменились. Откройте форму заново.");
  if (group.availableSeats < 1) throw conflict("Свободных мест пока нет.");
  if (
    c.educationLevelId &&
    !(await tx.educationLevel.count({ where: { id: c.educationLevelId } }))
  )
    throw new DomainError(400, "Выберите существующий уровень.");
}
/** One application of a parent (registered or guest); the caller has checked the parent. */
export async function createApplication(
  tx: Prisma.TransactionClient,
  parentId: string,
  c: ApplyInput,
  guestName: string | null = null,
) {
  await lockGroup(tx, c.groupId);
  const duplicate = await tx.application.findUnique({
    where: { requestId: c.requestId },
    include: { relationship: true },
  });
  if (duplicate) {
    if (
      duplicate.relationship.parentId !== parentId ||
      duplicate.relationship.groupId !== c.groupId ||
      duplicate.revisionId !== c.revisionId ||
      duplicate.educationLevelId !== (c.educationLevelId || null)
    )
      throw conflict("Идентификатор запроса уже использован.");
    return { id: duplicate.id };
  }
  await checkApplicationTarget(tx, c);
  const revision = await tx.groupRevision.findUniqueOrThrow({
    where: { id: c.revisionId },
    select: { lessonPriceTiyn: true, timezone: true, title: true },
  });
  const rel = await tx.parentGroupRelationship.upsert({
    where: { parentId_groupId: { parentId, groupId: c.groupId } },
    create: {
      parentId,
      groupId: c.groupId,
      agreedLessonTiyn: revision.lessonPriceTiyn,
      agreedTimezone: revision.timezone,
      termsAppliedAt: new Date(),
    },
    update: {},
  });
  if (
    await tx.application.count({
      where: { relationshipId: rel.id, status: "PENDING" },
    })
  )
    throw conflict("У вас уже есть ожидающая заявка в эту группу.");
  if (
    await tx.enrollment.count({
      where: {
        relationshipId: rel.id,
        status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] },
      },
    })
  )
    throw conflict("Вы уже участвуете в этой группе.");
  const app = await tx.application.create({
    data: {
      requestId: c.requestId,
      relationshipId: rel.id,
      revisionId: c.revisionId,
      educationLevelId: c.educationLevelId || null,
      contactSharingVersion: CONTACT_SHARING_VERSION,
      guestName,
    },
  });
  await tx.auditEvent.create({
    data: {
      actorId: parentId,
      action: "application.apply",
      targetId: app.id,
    },
  });
  const owner = await tx.group.findUniqueOrThrow({
    where: { id: c.groupId },
    select: { teacherId: true },
  });
  await queueApplicationUpdate(tx, owner.teacherId, "apply", {
    id: app.id,
    title: revision.title,
  });
  return { id: app.id };
}
type Command = Exclude<
  ReturnType<typeof applicationCommandSchema.parse>,
  { action: "apply" }
>;
async function decide(
  tx: Prisma.TransactionClient,
  user: { id: string; role: string },
  c: Command,
  parentAction: boolean,
) {
  const scope =
    user.role === "PARENT"
      ? { parentId: user.id }
      : { group: { teacherId: user.id } };
  const lookup = await tx.application.findFirst({
    where: { id: c.id, relationship: scope },
    select: { relationship: { select: { groupId: true } } },
  });
  if (!lookup) throw new DomainError(404, "Заявка не найдена.");
  await lockGroup(tx, lookup.relationship.groupId);
  const app = await tx.application.findFirst({
    where: { id: c.id, relationship: scope },
    include,
  });
  if (!app) throw new DomainError(404, "Заявка не найдена.");
  if (c.action === "approve" && app.status === "APPROVED")
    return { id: app.id }; // Повтор не создаёт зачисление или письмо.
  if (app.version !== c.version) throw conflict();
  const group = app.relationship.group;
  if (c.action === "plan-first-lesson") {
    if (
      app.status !== "APPROVED" ||
      !app.enrollment ||
      !["ACTIVE", "CANCELLATION_REQUESTED"].includes(app.enrollment.status)
    )
      throw conflict(
        "Планировать занятие можно для действующего участника группы.",
      );
    await tx.enrollment.update({
      where: { id: app.enrollment.id },
      data: { plannedFirstLessonDate: new Date(c.date + "T00:00:00Z") },
    });
    await tx.application.update({
      where: { id: app.id },
      data: { version: { increment: 1 } },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        targetId: app.enrollment.id,
        action: "application.first-lesson-planned",
      },
    });
    return { id: app.id };
  }
  if (c.action === "approve") {
    if (app.status !== "PENDING") throw conflict("Заявка уже обработана.");
    await actor(tx, app.relationship.parentId, "PARENT", true);
    const visible = await eligible(tx, group.id);
    if (!visible) throw conflict("Группа должна быть опубликована и одобрена.");
    if (visible.revisionId !== app.revisionId)
      throw conflict(
        "Условия изменились. Родитель должен отменить старую заявку и отправить новую.",
      );
    if (visible.availableSeats < 1)
      throw conflict("Последнее место уже занято.");
    const active = await tx.enrollment.count({
      where: {
        relationshipId: app.relationshipId,
        status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] },
      },
    });
    if (active) throw conflict("Участие уже активно.");
    if (
      app.relationship.tariff === "ONE_WEEK_LESSON_VALUE" &&
      app.relationship.agreedLessonTiyn === null
    ) {
      const revision = await tx.groupRevision.findUniqueOrThrow({
        where: { id: app.revisionId },
      });
      if (revision.lessonPriceTiyn)
        await tx.parentGroupRelationship.update({
          where: { id: app.relationshipId },
          data: { agreedLessonTiyn: revision.lessonPriceTiyn },
        });
    }
    if (
      app.relationship.tariff === "LEGACY_THREE_MONTH_PERCENT" &&
      app.relationship.commissionRateBps === null
    ) {
      const policy = await tx.commissionPolicy.findUniqueOrThrow({
        where: { key: "default" },
      });
      await tx.parentGroupRelationship.update({
        where: { id: app.relationshipId },
        data: {
          commissionRateBps: policy.rateBps,
          qualifyingMonthLimit: policy.qualifyingMonthLimit,
        },
      });
    }
    const en = await tx.enrollment.create({
      data: {
        relationshipId: app.relationshipId,
        applicationId: app.id,
        events: { create: { actorId: user.id, action: "APPROVED" } },
      },
    });
    await tx.application.update({
      where: { id: app.id },
      data: {
        status: "APPROVED",
        decidedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await tx.group.update({
      where: { id: group.id },
      data: { version: { increment: 1 } },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: "application.approve",
        targetId: en.id,
      },
    });
  } else if (c.action === "reject" || c.action === "cancel-pending") {
    if (app.status !== "PENDING")
      throw conflict("Можно изменить только ожидающую заявку.");
    await tx.application.update({
      where: { id: app.id },
      data: {
        status: c.action === "reject" ? "REJECTED" : "CANCELLED",
        decisionReason: c.action === "reject" ? c.reason : null,
        decidedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: `application.${c.action}`,
        targetId: app.id,
      },
    });
  } else {
    if (!("reason" in c)) throw new DomainError(400, "Укажите причину.");
    const en = app.enrollment;
    if (app.status !== "APPROVED" || !en)
      throw conflict("Нет активного участия.");
    if (c.action === "request-cancellation") {
      if (en.status !== "ACTIVE")
        throw conflict("Запрос отмены уже отправлен или участие завершено.");
      await tx.enrollment.update({
        where: { id: en.id },
        data: {
          status: "CANCELLATION_REQUESTED",
          cancellationReason: c.reason,
          events: {
            create: {
              actorId: user.id,
              action: "CANCELLATION_REQUESTED",
              reason: c.reason,
            },
          },
        },
      });
    } else {
      if (
        c.action === "confirm-cancellation" &&
        en.status !== "CANCELLATION_REQUESTED"
      )
        throw conflict("Нет запроса отмены от родителя.");
      if (c.action === "complete" && en.status !== "ACTIVE")
        throw conflict(
          "Можно завершить только активное участие. Запрос отмены подтвердите отдельно.",
        );
      await tx.enrollment.update({
        where: { id: en.id },
        data: {
          status: c.action === "complete" ? "COMPLETED" : "CANCELLED",
          endedAt: new Date(),
          endedReason: c.reason,
          events: {
            create: {
              actorId: user.id,
              action: c.action === "complete" ? "COMPLETED" : "CANCELLED",
              reason: c.reason,
            },
          },
        },
      });
      await tx.group.update({
        where: { id: group.id },
        data: { version: { increment: 1 } },
      });
    }
    await tx.application.update({
      where: { id: app.id },
      data: { version: { increment: 1 } },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: `application.${c.action}`,
        targetId: en.id,
      },
    });
  }
  await queueApplicationUpdate(
    tx,
    parentAction ? app.relationship.group.teacherId : app.relationship.parentId,
    c.action,
    { id: app.id, title: app.revision.title },
  );
  return { id: app.id };
}

export async function applicationList(
  headers: Headers,
  page = 1,
  filter = "all",
) {
  const user = await requireUser(headers, [...roles]);
  const where = {
    ...(filter === "new"
      ? { status: "PENDING" as const }
      : filter === "students"
        ? { status: "APPROVED" as const }
        : {}),
    relationship:
      user.role === "PARENT"
        ? { parentId: user.id }
        : { group: { teacherId: user.id } },
  };
  const [items, total] = await db.$transaction([
    db.application.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
      skip: (page - 1) * 20,
      select: {
        id: true,
        relationshipId: true,
        status: true,
        createdAt: true,
        revision: { select: { title: true, startDate: true } },
        enrollment: {
          select: {
            status: true,
            startedAt: true,
            plannedFirstLessonDate: true,
          },
        },
        guestName: true,
        relationship: {
          select: { parent: { select: { name: true, guest: true } } },
        },
      },
    }),
    db.application.count({ where }),
  ]);
  return {
    // A guest is shown by the name typed in this application only.
    items: items.map(({ guestName, ...a }) => ({
      ...a,
      relationship: {
        parent: {
          guest: a.relationship.parent.guest,
          name: a.relationship.parent.guest
            ? (guestName ?? "")
            : a.relationship.parent.name,
        },
      },
      revision: { ...a.revision, title: publicText(a.revision.title) },
    })),
    total,
    role: user.role,
  };
}
export async function applicationDetail(headers: Headers, id: string) {
  const user = await requireUser(headers, [...roles]);
  return db.$transaction(
    async (tx) => {
      const app = await tx.application.findFirst({
        where: {
          id,
          relationship:
            user.role === "PARENT"
              ? { parentId: user.id }
              : { group: { teacherId: user.id } },
        },
        select: {
          id: true,
          status: true,
          version: true,
          createdAt: true,
          decidedAt: true,
          decisionReason: true,
          contactSharingVersion: true,
          guestName: true,
          educationLevel: { select: { name: true } },
          revision: {
            select: {
              title: true,
              description: true,
              monthlyPriceTiyn: true,
              teachingLanguage: true,
              timezone: true,
              startDate: true,
              format: true,
              city: { select: { name: true } },
              venue: true,
              schedule: {
                select: { weekday: true, startMinute: true, endMinute: true },
                orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
              },
            },
          },
          enrollment: {
            select: {
              id: true,
              status: true,
              startedAt: true,
              plannedFirstLessonDate: true,
              endedAt: true,
              cancellationReason: true,
              endedReason: true,
            },
          },
          relationship: {
            select: {
              parent: {
                select: {
                  id: true,
                  emailVerified: true,
                  suspended: true,
                  guest: true,
                  name: true,
                },
              },
              group: {
                select: {
                  id: true,
                  slug: true,
                  teacher: {
                    select: { id: true, emailVerified: true, suspended: true },
                  },
                },
              },
              commissionRateBps: true,
              qualifyingMonthLimit: true,
            },
          },
        },
      });
      if (!app) throw new DomainError(404, "Заявка не найдена.");
      const { relationship, ...safe } = app;
      const active =
        app.status === "APPROVED" &&
        app.enrollment &&
        ["ACTIVE", "CANCELLATION_REQUESTED"].includes(app.enrollment.status);
      // A guest parent has no confirmed email: after approval the teacher gets its name
      // and WhatsApp phone only. Before approval nothing is shown, as for everyone.
      const guest = relationship.parent.guest;
      let contact: { email: string | null; phone: string | null } | null = null;
      if (
        active &&
        (relationship.parent.emailVerified || guest) &&
        !relationship.parent.suspended &&
        relationship.group.teacher.emailVerified &&
        !relationship.group.teacher.suspended
      ) {
        const person =
          user.role === "PARENT"
            ? relationship.group.teacher
            : relationship.parent;
        contact = await tx.user.findUnique({
          where: { id: person.id },
          select: { email: true, phone: true },
        });
        if (contact && guest && user.role === "TEACHER")
          contact = { email: null, phone: contact.phone };
      }
      return {
        ...safe,
        revision: {
          ...safe.revision,
          title: publicText(safe.revision.title),
          description: publicText(safe.revision.description),
          venue: safe.revision.venue ? publicText(safe.revision.venue) : null,
          teachingLanguage: publicText(safe.revision.teachingLanguage),
          city: safe.revision.city
            ? { name: publicText(safe.revision.city.name) }
            : null,
        },
        educationLevel: safe.educationLevel
          ? { name: publicText(safe.educationLevel.name) }
          : null,
        role: user.role,
        groupSlug: relationship.group.slug,
        guest,
        parentName:
          user.role === "TEACHER"
            ? guest
              ? (app.guestName ?? "")
              : relationship.parent.name
            : null,
        contact,
        commissionRateBps: relationship.commissionRateBps,
        qualifyingMonthLimit: relationship.qualifyingMonthLimit,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export async function applicationFormData(headers: Headers, slug: string) {
  await requireUser(headers, ["PARENT"]);
  return publicApplicationForm(slug);
}
/** Group and levels for an application form; public data only (guest form). */
export async function publicApplicationForm(slug: string) {
  const rows = await db.$queryRaw<
    {
      id: string;
      revisionId: string;
      title: string;
      monthlyPriceTiyn: bigint;
      availableSeats: number;
      timezone: string;
      schedule: { weekday: number; startMinute: number; endMinute: number }[];
    }[]
  >(
    Prisma.sql`${publicCte(true)} SELECT "id","revisionId","title","monthlyPriceTiyn","availableSeats","timezone","schedule" FROM public_groups WHERE "slug"=${slug}`,
  );
  const group = rows[0];
  if (!group) throw new DomainError(404, "Группа недоступна для заявок.");
  const levels = await db.educationLevel.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return {
    group: { ...group, title: publicText(group.title) },
    levels: levelOrder(levels.map((l) => ({ ...l, name: publicText(l.name) }))),
  };
}
