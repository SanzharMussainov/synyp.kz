import { randomUUID } from "node:crypto";
import { levelOrder } from "@/modules/catalog/presentation";
import { db } from "@/lib/db";
import { type Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/modules/auth/service";
import { DomainError } from "@/modules/auth/errors";
import { tiyn } from "@/modules/catalog/filters";
import { commandSchema, groupSchema } from "./validation";
import { contactFlags } from "./contacts";
import { hasContactPhone } from "@/modules/auth/phone";

const active = ["DRAFT", "PENDING_REVIEW"] as const;
const conflict = () =>
  new DomainError(
    409,
    "Данные изменились. Обновите страницу перед сохранением.",
  );
async function actor(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<
    { role: string; emailVerified: boolean; suspended: boolean }[]
  >`SELECT "role","emailVerified","suspended" FROM "User" WHERE "id"=${id} FOR SHARE`;
  const user = rows[0];
  if (!user || user.role !== "TEACHER" || !user.emailVerified || user.suspended)
    throw new DomainError(403, "Доступ запрещён.");
}
async function occupied(tx: Prisma.TransactionClient, groupId: string) {
  return tx.enrollment.count({
    where: {
      relationship: { groupId },
      status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] },
    },
  });
}
async function taxonomy(
  tx: Prisma.TransactionClient,
  data: ReturnType<typeof groupSchema.parse>,
) {
  const found = await Promise.all([
    tx.subject.count({ where: { id: data.subjectId } }),
    data.levelId ? tx.educationLevel.count({ where: { id: data.levelId } }) : 1,
    data.examId ? tx.examType.count({ where: { id: data.examId } }) : 1,
    data.cityId ? tx.city.count({ where: { id: data.cityId } }) : 1,
    data.examComponentId
      ? tx.examComponentLink.count({
          where: { examId: data.examId!, componentId: data.examComponentId },
        })
      : 1,
  ]);
  if (found.some((n) => n !== 1))
    throw new DomainError(400, "Выберите существующие значения справочников.");
}
function revisionData(data: ReturnType<typeof groupSchema.parse>) {
  const { capacity, monthlyPrice, lessonPrice, startDate, schedule, ...rest } =
    data;
  const flags = contactFlags(
    data.title,
    data.description,
    data.venue,
    data.teachingLanguage,
  );
  return {
    ...rest,
    venue: rest.venue || null,
    proposedCapacity: capacity,
    lessonPriceTiyn: lessonPrice ? tiyn(lessonPrice) : null,
    monthlyPriceTiyn: tiyn(monthlyPrice)!,
    startDate: new Date(startDate + "T00:00:00Z"),
    contactFlags: flags,
    contactReviewRequired: flags.length > 0,
    schedule: { create: schedule },
  };
}
function slug(title: string, id: string) {
  // i18n-ignore: алфавит для транслитерации адреса, не текст.
  const ru = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
    latin = [
      "a",
      "b",
      "v",
      "g",
      "d",
      "e",
      "yo",
      "zh",
      "z",
      "i",
      "y",
      "k",
      "l",
      "m",
      "n",
      "o",
      "p",
      "r",
      "s",
      "t",
      "u",
      "f",
      "kh",
      "ts",
      "ch",
      "sh",
      "sch",
      "",
      "y",
      "",
      "e",
      "yu",
      "ya",
    ];
  const text = [...title.toLowerCase()]
    .map((c) => (ru.includes(c) ? latin[ru.indexOf(c)] : c))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 55)
    .replace(/-$/g, "");
  return `${text || "gruppa"}-${id}`;
}
export async function teachingCommand(headers: Headers, input: unknown) {
  const user = await requireUser(headers, ["TEACHER"]);
  const command = commandSchema.parse(input);
  return db.$transaction(async (tx) => {
    await actor(tx, user.id);
    if (command.action === "suggest-level") {
      if (contactFlags(command.name).length)
        throw new DomainError(
          400,
          "Контакты и ссылки в названии уровня запрещены.",
        );
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id + ":" + command.name.toLocaleLowerCase("ru").replace(/\s+/g, " ")}))::text`;
      const suggestion = await tx.taxonomySuggestion.upsert({
        where: {
          userId_normalizedName: {
            userId: user.id,
            normalizedName: command.name
              .toLocaleLowerCase("ru")
              .replace(/\s+/g, " "),
          },
        },
        create: {
          userId: user.id,
          name: command.name,
          normalizedName: command.name
            .toLocaleLowerCase("ru")
            .replace(/\s+/g, " "),
        },
        update: {},
      });
      return { id: suggestion.id };
    }
    if (
      command.action === "profile-save" ||
      command.action === "profile-submit"
    ) {
      await tx.$queryRaw`SELECT "userId" FROM "TeacherProfile" WHERE "userId"=${user.id} FOR UPDATE`;
      const profile = await tx.teacherProfile.findUnique({
        where: { userId: user.id },
      });
      if (!profile) throw new DomainError(404, "Профиль не найден.");
      if (profile.version !== command.version) throw conflict();
      if (command.action === "profile-save") {
        await tx.teacherProfileRevision.updateMany({
          where: { profileId: user.id, status: { in: [...active] } },
          data: { status: "SUPERSEDED" },
        });
        const flags = contactFlags(
          command.data.displayName,
          command.data.biography,
        );
        await tx.teacherProfileRevision.create({
          data: {
            ...command.data,
            profileId: user.id,
            contactFlags: flags,
            contactReviewRequired: flags.length > 0,
          },
        });
      } else {
        const revision = await tx.teacherProfileRevision.findFirst({
          where: { profileId: user.id, status: "DRAFT" },
        });
        if (!revision)
          throw new DomainError(409, "Сначала сохраните черновик профиля.");
        await tx.teacherProfileRevision.update({
          where: { id: revision.id },
          data: {
            status: "PENDING_REVIEW",
            contactFlags: contactFlags(
              revision.displayName,
              revision.biography,
            ),
            contactReviewRequired:
              contactFlags(revision.displayName, revision.biography).length > 0,
          },
        });
      }
      await tx.teacherProfile.update({
        where: { userId: user.id },
        data: {
          version: { increment: 1 },
          slug: profile.slug || `prepodavatel-${randomUUID()}`,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId: user.id,
          action: `teaching.${command.action}`,
          targetId: user.id,
        },
      });
      return { id: user.id };
    }
    if (command.action === "create") {
      await taxonomy(tx, command.data);
      const id = randomUUID();
      const group = await tx.group.create({
        data: {
          id,
          teacherId: user.id,
          slug: slug(command.data.title, id),
          capacity: command.data.capacity,
          revisions: { create: revisionData(command.data) },
        },
      });
      await tx.auditEvent.create({
        data: { actorId: user.id, action: "teaching.create", targetId: id },
      });
      return { id: group.id };
    }
    // Тот же FOR UPDATE должен использовать будущий сервис зачислений этапа 5.
    await tx.$queryRaw`SELECT "id" FROM "Group" WHERE "id"=${command.id} AND "teacherId"=${user.id} FOR UPDATE`;
    const group = await tx.group.findFirst({
      where: { id: command.id, teacherId: user.id },
    });
    if (!group) throw new DomainError(404, "Группа не найдена.");
    if (group.version !== command.version) throw conflict();
    if (group.status === "ARCHIVED")
      throw new DomainError(409, "Группа в архиве. Изменения недоступны.");
    const enrolled = await occupied(tx, group.id);
    if (command.action === "save") {
      await taxonomy(tx, command.data);
      if (command.data.capacity < enrolled + group.externallyOccupiedSeats)
        throw new DomainError(409, "Вместимость меньше числа занятых мест.");
      await tx.groupRevision.updateMany({
        where: { groupId: group.id, status: { in: [...active] } },
        data: { status: "SUPERSEDED" },
      });
      await tx.groupRevision.create({
        data: { groupId: group.id, ...revisionData(command.data) },
      });
      await tx.group.update({
        where: { id: group.id },
        data: {
          ...(!group.publishedRevisionId
            ? { status: "DRAFT", capacity: command.data.capacity }
            : {}),
          version: { increment: 1 },
        },
      });
    } else if (command.action === "submit") {
      const contact = await tx.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { phone: true },
      });
      if (!hasContactPhone(contact.phone))
        throw new DomainError(
          400,
          "Добавьте контактный телефон в личных данных перед публикацией группы.",
        );
      const revision = await tx.groupRevision.findFirst({
        where: { groupId: group.id, status: "DRAFT" },
      });
      if (!revision)
        throw new DomainError(409, "Сначала сохраните черновик группы.");
      if (
        (revision.proposedCapacity ?? group.capacity) <
        enrolled + group.externallyOccupiedSeats
      )
        throw new DomainError(409, "Вместимость меньше числа занятых мест.");
      await tx.groupRevision.update({
        where: { id: revision.id },
        data: {
          status: "PENDING_REVIEW",
          contactFlags: contactFlags(
            revision.title,
            revision.description,
            revision.venue || "",
            revision.teachingLanguage,
          ),
          contactReviewRequired:
            contactFlags(
              revision.title,
              revision.description,
              revision.venue || "",
              revision.teachingLanguage,
            ).length > 0,
        },
      });
      await tx.group.update({
        where: { id: group.id },
        data: {
          ...(!group.publishedRevisionId ? { status: "PENDING_REVIEW" } : {}),
          version: { increment: 1 },
        },
      });
    } else if (command.action === "seats") {
      const draft = await tx.groupRevision.findFirst({
        where: { groupId: group.id, status: { in: [...active] } },
      });
      const capacity = Math.min(
        group.capacity,
        draft?.proposedCapacity ?? group.capacity,
      );
      if (enrolled + command.seats > capacity)
        throw new DomainError(
          409,
          "Недостаточно мест с учётом текущей и предложенной вместимости.",
        );
      await tx.group.update({
        where: { id: group.id },
        data: {
          externallyOccupiedSeats: command.seats,
          version: { increment: 1 },
        },
      });
    } else {
      const statuses = {
        pause: "PAUSED",
        resume: "PUBLISHED",
        archive: "ARCHIVED",
      } as const;
      if (command.action === "pause" && group.status !== "PUBLISHED")
        throw new DomainError(
          409,
          "Приостановить можно только опубликованную группу.",
        );
      if (command.action === "resume") {
        const revision = group.publishedRevisionId
          ? await tx.groupRevision.findUnique({
              where: { id: group.publishedRevisionId },
            })
          : null;
        if (
          group.status !== "PAUSED" ||
          !revision ||
          revision.status !== "APPROVED" ||
          !revision.approvedAt ||
          revision.contactReviewRequired
        )
          throw new DomainError(
            409,
            "Нет одобренной версии для возобновления.",
          );
      }
      if (command.action === "archive")
        await tx.groupRevision.updateMany({
          where: { groupId: group.id, status: { in: [...active] } },
          data: { status: "SUPERSEDED" },
        });
      await tx.group.update({
        where: { id: group.id },
        data: { status: statuses[command.action], version: { increment: 1 } },
      });
    }
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: `teaching.${command.action}`,
        targetId: group.id,
      },
    });
    return { id: group.id };
  });
}
export async function teachingData(headers: Headers, id?: string, page = 1) {
  const user = await requireUser(headers, ["TEACHER"]);
  const groups = await db.group.findMany({
    where: { teacherId: user.id, ...(id ? { id } : {}) },
    orderBy: { createdAt: "desc" },
    take: id ? 1 : 20,
    skip: id ? 0 : (page - 1) * 20,
    include: {
      _count: {
        select: {
          relationships: {
            where: {
              enrollments: {
                some: { status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] } },
              },
            },
          },
        },
      },
      revisions: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        include: {
          schedule: { orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] },
        },
      },
    },
  });
  if (id && !groups.length) throw new DomainError(404, "Группа не найдена.");
  const profile = await db.teacherProfile.findUniqueOrThrow({
    where: { userId: user.id },
    include: {
      revisions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
    },
  });
  const total = await db.group.count({ where: { teacherId: user.id } });
  const rejected = groups.flatMap((group) =>
    group.revisions.filter((r) => r.status === "REJECTED").map((r) => r.id),
  );
  const decisions = rejected.length
    ? await db.auditEvent.findMany({
        where: {
          targetId: { in: rejected },
          action: { startsWith: "admin.review.group.reject." },
        },
        select: { targetId: true, action: true },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const rejectionReasons = new Map<string, string>();
  for (const decision of decisions)
    if (decision.targetId && !rejectionReasons.has(decision.targetId))
      rejectionReasons.set(
        decision.targetId,
        decision.action.split(".").at(-1)!,
      );
  // Заявки без ответа — для главной кабинета; странице одной группы не нужны.
  const waiting = id
    ? 0
    : await db.application.count({
        where: {
          status: "PENDING",
          relationship: { group: { teacherId: user.id } },
        },
      });
  return { groups, profile, total, rejectionReasons, waiting };
}
export async function teachingOptions(headers: Headers) {
  await requireUser(headers, ["TEACHER"]);
  const select = { id: true, name: true };
  const orderBy = { name: "asc" } as const;
  const [subjects, levels, exams, cities, components] = await Promise.all([
    db.subject.findMany({
      select: { ...select, category: { select: { name: true } } },
      orderBy,
    }),
    db.educationLevel.findMany({ select, orderBy }),
    db.examType.findMany({ select, orderBy }),
    db.city.findMany({ select, orderBy }),
    db.examComponentLink.findMany({
      select: {
        examId: true,
        specification: true,
        component: { select: { id: true, name: true, subjectId: true } },
      },
      orderBy: { component: { name: "asc" } },
    }),
  ]);
  return {
    subjects,
    levels: levelOrder(levels),
    exams,
    cities,
    components: components.map(({ component, ...link }) => ({
      ...component,
      ...link,
    })),
  };
}
