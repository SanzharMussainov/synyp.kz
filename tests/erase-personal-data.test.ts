// Настоящее удаление данных (решение владельца от 22 декабря 2026 года): команда
// оператора scripts/erase-user.ts. Работает под ролью владельца объектов, как на сервере.
import { afterAll, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db as fixture } from "./fixture-db";
import { db as runtime } from "@/lib/db";
import { PrismaClient } from "@/generated/prisma/client";
import { SerialPrismaPg } from "@/lib/serial-pg";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import {
  eraseAccount,
  eraseGuest,
  findGuest,
  listEraseRequests,
} from "@/admin-tools/erase-personal-data";
import { publicGroup } from "@/modules/catalog/service";

// fixture-db has already refused anything but synyp_test on 127.0.0.1:5434.
const url = new URL(process.env.FIXTURE_DATABASE_URL!);
url.searchParams.set("options", "-c role=synyp_owner");
const owner = new PrismaClient({
  adapter: new SerialPrismaPg({ connectionString: url.href }),
  log: [],
});
const SECRET = "Synthetic-private-marker";
let teacherId = "",
  groupId = "",
  revisionId = "";

async function parent(guest = false) {
  const user = await fixture.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      name: guest ? "Гость" : SECRET,
      phone: "+77010000077",
      city: SECRET,
      emailVerified: !guest,
      guest,
      role: "PARENT",
    },
  });
  if (!guest) {
    await fixture.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: "synthetic",
      },
    });
    await fixture.session.create({
      data: {
        userId: user.id,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 86400000),
        ipAddress: "192.0.2.1",
      },
    });
    await fixture.outboxMessage.create({
      data: {
        subjectId: user.id,
        encryptedPayload: "synthetic",
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
  }
  return user;
}
async function application(
  parentId: string,
  status: "PENDING" | "APPROVED",
  guestName: string | null = null,
  group = { groupId, revisionId },
) {
  const relationship = await fixture.parentGroupRelationship.create({
    data: { parentId, groupId: group.groupId },
  });
  const app = await fixture.application.create({
    data: {
      requestId: randomUUID(),
      relationshipId: relationship.id,
      revisionId: group.revisionId,
      status,
      decidedAt: status === "PENDING" ? null : new Date(),
      contactSharingVersion: "test",
      guestName,
    },
  });
  const enrollment =
    status === "APPROVED"
      ? await fixture.enrollment.create({
          data: { relationshipId: relationship.id, applicationId: app.id },
        })
      : null;
  return { app, enrollment };
}
const request = (
  userId: string,
  status: "PENDING" | "PROCESSING" = "PROCESSING",
) => fixture.accountDeletionRequest.create({ data: { userId, status } });
/** Every text value of the tables that hold what people typed. */
const everything = async () =>
  JSON.stringify(
    [
      await fixture.user.findMany(),
      await fixture.account.findMany(),
      await fixture.session.findMany(),
      await fixture.application.findMany(),
      await fixture.teacherContribution.findMany(),
      await fixture.contributionComplaint.findMany(),
      await fixture.teacherProfile.findMany(),
      await fixture.teacherProfileRevision.findMany(),
      await fixture.group.findMany({ include: { revisions: true } }),
    ],
    (_, v) => (typeof v === "bigint" ? String(v) : v),
  );

beforeEach(async () => {
  await fixture.$executeRawUnsafe(
    'TRUNCATE "User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent","OutboxMessage" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "false";
  teacherId = (await createCatalogFixture()).teacherId;
  await fixture.group.updateMany({ data: { isDemo: false } });
  await fixture.teacherProfile.updateMany({ data: { isDemo: false } });
  const group = await fixture.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  groupId = group.id;
  revisionId = group.publishedRevisionId!;
});
afterAll(async () => {
  await owner.$disconnect();
  await fixture.$disconnect();
  await runtime.$disconnect();
});

it("ERASE-01 родитель: вход, контакты, отзыв и участие исчезают, след остаётся без данных", async () => {
  const user = await parent();
  const active = await application(user.id, "APPROVED");
  const other = await fixture.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-1" },
  });
  const waiting = await application(user.id, "PENDING", null, {
    groupId: other.id,
    revisionId: other.publishedRevisionId!,
  });
  const review = await fixture.teacherContribution.create({
    data: {
      kind: "REVIEW",
      teacherId,
      parentId: user.id,
      enrollmentId: active.enrollment!.id,
      stars: 5,
      body: SECRET + " отзыв родителя",
      author: SECRET,
    },
  });
  await fixture.contributionComplaint.create({
    data: {
      contributionId: review.id,
      reporterId: teacherId,
      reason: SECRET,
    },
  });
  // Сначала запрос принимает администратор.
  const r = await request(user.id, "PENDING");
  await expect(eraseAccount(owner, r.id)).rejects.toThrow(/примите запрос/);
  await fixture.accountDeletionRequest.update({
    where: { id: r.id },
    data: { status: "PROCESSING" },
  });
  expect(await eraseAccount(owner, r.id)).toMatchObject({
    cancelledApplications: 1,
    endedLessons: 1,
  });
  const text = await everything();
  for (const value of [SECRET, user.email, "+77010000077", "192.0.2.1"])
    expect(text).not.toContain(value);
  expect(
    await fixture.user.findUniqueOrThrow({ where: { id: user.id } }),
  ).toMatchObject({ suspended: true, emailVerified: false, phone: null });
  expect(await fixture.account.count({ where: { userId: user.id } })).toBe(0);
  expect(
    await fixture.outboxMessage.count({ where: { subjectId: user.id } }),
  ).toBe(0);
  expect(
    await fixture.enrollment.findUniqueOrThrow({
      where: { id: active.enrollment!.id },
    }),
  ).toMatchObject({ status: "CANCELLED", endedReason: "NO_LONGER_NEEDED" });
  expect(
    (
      await fixture.application.findUniqueOrThrow({
        where: { id: waiting.app.id },
      })
    ).status,
  ).toBe("CANCELLED");
  expect(
    (
      await fixture.accountDeletionRequest.findUniqueOrThrow({
        where: { id: r.id },
      })
    ).status,
  ).toBe("COMPLETED");
  expect(
    await fixture.auditEvent.count({
      where: { action: "USER_DATA_ERASED", targetId: user.id },
    }),
  ).toBe(1);
  // Повторно тот же запрос не выполняется.
  await expect(eraseAccount(owner, r.id)).rejects.toThrow();
});

it("ERASE-02 преподаватель: ученик мешает удалению, потом исчезают профиль, фото и группы", async () => {
  await fixture.user.update({
    where: { id: teacherId },
    data: { name: SECRET, phone: "+77010000088" },
  });
  await fixture.teacherProfile.update({
    where: { userId: teacherId },
    data: { displayName: SECRET },
  });
  await fixture.teacherProfileRevision.updateMany({
    where: { profileId: teacherId },
    data: { displayName: SECRET, biography: SECRET },
  });
  await fixture.groupRevision.updateMany({
    where: { group: { teacherId } },
    data: { title: SECRET, description: SECRET },
  });
  const fileKey = randomUUID();
  await fixture.teacherContribution.create({
    data: { kind: "AVATAR", teacherId, fileKey },
  });
  const user = await parent();
  const { enrollment } = await application(user.id, "APPROVED");
  const r = await request(teacherId);
  expect(await publicGroup("demo-lesson-2")).toBeTruthy();
  expect((await listEraseRequests(owner))[0]).toMatchObject({
    id: r.id,
    blockers: ["Не завершено участие учеников: 1."],
  });
  await expect(eraseAccount(owner, r.id)).rejects.toThrow(/Не завершено/);
  await fixture.enrollment.update({
    where: { id: enrollment!.id },
    data: { status: "COMPLETED", endedAt: new Date() },
  });
  // Без каталога фотографий удаление останавливается и ничего не меняет.
  const before = await everything();
  await expect(eraseAccount(owner, r.id)).rejects.toThrow(/SYNYP_AVATAR_ROOT/);
  expect(await everything()).toBe(before);
  const removed: string[] = [];
  expect(
    await eraseAccount(owner, r.id, async (key) => void removed.push(key)),
  ).toMatchObject({ photosLeft: 0 });
  expect(removed).toEqual([fileKey]);
  await fixture.user.update({
    where: { id: user.id },
    data: { name: "Р", city: null },
  });
  const text = await everything();
  for (const value of [SECRET, "+77010000088", "catalog-fixture@example.test"])
    expect(text).not.toContain(value);
  expect(await publicGroup("demo-lesson-2")).toBeNull();
  expect(
    await fixture.group.count({
      where: { teacherId, status: { not: "ARCHIVED" } },
    }),
  ).toBe(0);
});

it("ERASE-03 гость: имя и телефон удаляются, номер снова можно использовать", async () => {
  const guest = await parent(true);
  const { app } = await application(guest.id, "PENDING", SECRET);
  expect((await findGuest(owner, "+77010000077"))?.id).toBe(guest.id);
  expect(await findGuest(owner, "+77010000078")).toBeNull();
  // Зарегистрированный аккаунт этой командой не удалить.
  const registered = await fixture.user.create({
    data: {
      email: "registered@example.test",
      name: "Родитель",
      emailVerified: true,
      role: "PARENT",
    },
  });
  await expect(eraseGuest(owner, registered.id)).rejects.toThrow();
  await eraseGuest(owner, guest.id);
  expect(await findGuest(owner, "+77010000077")).toBeNull();
  expect(
    await fixture.application.findUniqueOrThrow({ where: { id: app.id } }),
  ).toMatchObject({ guestName: null, status: "CANCELLED" });
  await fixture.user.update({ where: { id: guest.id }, data: { city: null } });
  expect(await everything()).not.toContain(SECRET);
  await parent(true);
});

it("ERASE-04 роль приложения удалить данные не может", async () => {
  const user = await parent();
  const r = await request(user.id);
  await expect(eraseAccount(runtime, r.id)).rejects.toThrow();
  expect(
    await fixture.user.findUniqueOrThrow({ where: { id: user.id } }),
  ).toMatchObject({ name: SECRET });
});
