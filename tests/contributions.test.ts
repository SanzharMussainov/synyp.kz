import { beforeAll, beforeEach, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { db as fixture } from "./fixture-db";
import { db } from "@/lib/db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { enrollTestAdmin } from "./mfa-helper";
import { applicationCommand } from "@/modules/applications/service";
import { contribute } from "@/modules/reviews/service";
import { eligibleEnrollments } from "@/modules/reviews/eligibility";
import { cleanAvatarFiles, files } from "@/modules/reviews/avatar-files";
import { prepareReviewReminders } from "@/modules/reviews/reminders";
import { sendPendingMail } from "@/modules/notifications/outbox";
import { publicGroup } from "@/modules/catalog/service";
import { GET as avatarGet } from "@/app/api/avatars/[id]/route";
import { POST as contributionPost } from "@/app/api/contributions/route";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw Error("Only isolated synyp_test.");
const origin = "http://127.0.0.1:3000",
  password = "Synthetic-review-tests-only-2026";
let hashed = "",
  root = "",
  teacherId = "",
  parentId = "",
  enrollmentId = "";
let teacher = new Headers(),
  parent = new Headers(),
  admin = new Headers(),
  outsider = new Headers();
beforeAll(async () => {
  hashed = await hashPassword(password);
  root = await mkdtemp(path.join(os.tmpdir(), "synyp-review-tests-"));
  process.env.SYNYP_AVATAR_ROOT = root;
});
async function login(id: string, email: string) {
  await fixture.account.create({
    data: {
      userId: id,
      accountId: id,
      providerId: "credential",
      password: hashed,
    },
  });
  const response = await handleAuth(
    new Request(origin + "/api/auth/login", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
    "login",
  );
  expect(response.status).toBe(200);
  return new Headers({
    Origin: origin,
    Cookie: response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  });
}
beforeEach(async () => {
  await fixture.$executeRawUnsafe(
    'TRUNCATE "User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent","OutboxMessage" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "true";
  teacherId = (await createCatalogFixture()).teacherId;
  await fixture.group.updateMany({ data: { isDemo: false } });
  await fixture.teacherProfile.updateMany({ data: { isDemo: false } });
  teacher = await login(teacherId, "catalog-fixture@example.test");
  for (const role of ["PARENT", "ADMIN", "TEACHER"] as const) {
    const email = role.toLowerCase() + "-review@example.test";
    const user = await fixture.user.create({
      data: {
        name: "Synthetic adult",
        phone: "+77000000004",
        email,
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? {
              teacherProfile: {
                create: { displayName: "Другой преподаватель" },
              },
            }
          : {}),
      },
    });
    const headers = await login(user.id, email);
    if (role === "PARENT") {
      parent = headers;
      parentId = user.id;
    }
    if (role === "ADMIN") {
      admin = headers;
      await enrollTestAdmin(admin);
    }
    if (role === "TEACHER") outsider = headers;
  }
  const group = await fixture.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  const application = await applicationCommand(parent, {
    action: "apply",
    groupId: group.id,
    revisionId: group.publishedRevisionId!,
    requestId: randomUUID(),
    educationLevelId: "",
    contactConsent: true,
  });
  const row = await fixture.application.findUniqueOrThrow({
    where: { id: application.id! },
  });
  await applicationCommand(teacher, {
    action: "approve",
    id: row.id,
    version: row.version,
  });
  const enrollment = await fixture.enrollment.findUniqueOrThrow({
    where: { applicationId: row.id },
  });
  enrollmentId = enrollment.id;
  await fixture.enrollment.update({
    where: { id: enrollmentId },
    data: { startedAt: new Date(Date.now() - 15 * 86400000) },
  });
});
afterAll(async () => {
  await fixture.$disconnect();
  await db.$disconnect();
  await rm(root, { recursive: true, force: true });
});
function form(values: Record<string, string | Blob>) {
  const result = new FormData();
  result.set("requestId", randomUUID());
  for (const [key, value] of Object.entries(values)) result.set(key, value);
  return result;
}
const review = (extra: Record<string, string> = {}) =>
  form({
    action: "review",
    enrollmentId,
    stars: "5",
    text: "Понятные объяснения и полезная практика на занятии.",
    author: "",
    lessonConfirmed: "on",
    ...extra,
  });
async function submitReview(extra: Record<string, string> = {}) {
  const data = review(extra);
  await contribute(parent, data);
  return String(data.get("requestId"));
}
const moderate = (id: string, action = "approve", reason = "Спам") =>
  contribute(admin, form({ action, id, reason }));
async function upload(mime = "png") {
  const buffer = await sharp({
    create: { width: 12, height: 8, channels: 3, background: "blue" },
  })
    .toFormat(mime as "png")
    .toBuffer();
  const data = form({
    action: "upload",
    photo: new Blob([new Uint8Array(buffer)], { type: "image/" + mime }),
  });
  await contribute(teacher, data);
  return String(data.get("requestId"));
}
const getImage = (id: string, headers = new Headers()) =>
  avatarGet(new Request(origin + "/api/avatars/" + id, { headers }), {
    params: Promise.resolve({ id }),
  });

it.each(["jpeg", "png", "webp"])(
  "AVA upload %s remains private until MFA approval",
  async (format) => {
    const id = await upload(format);
    expect((await getImage(id)).status).toBe(404);
    expect((await getImage(id, teacher)).status).toBe(200);
    expect((await getImage(id, outsider)).status).toBe(404);
    await moderate(id);
    expect((await getImage(id)).headers.get("content-type")).toBe("image/webp");
    expect((await publicGroup("demo-lesson-2"))?.avatarId).toBe(id);
  },
);
it("AVA small copy keeps the access rules and exists only in listed sizes", async () => {
  const id = await upload();
  const small = (headers = new Headers(), size = "128") =>
    avatarGet(
      new Request(origin + "/api/avatars/" + id + "?size=" + size, {
        headers,
      }),
      { params: Promise.resolve({ id }) },
    );
  expect((await small()).status).toBe(404);
  expect((await small(outsider)).status).toBe(404);
  expect((await small(teacher)).status).toBe(200);
  await moderate(id);
  const response = await small();
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(
    await sharp(Buffer.from(await response.arrayBuffer())).metadata(),
  ).toMatchObject({ width: 128, height: 128, format: "webp" });
  for (const size of ["384", "64", "", "128px"])
    expect((await small(new Headers(), size)).status).toBe(404);
});
it("AVA replacement rejection keeps approved bytes; removal is owner-only", async () => {
  const first = await upload();
  await moderate(first);
  const before = await (await getImage(first)).arrayBuffer();
  const second = await upload();
  await moderate(second, "reject");
  expect(Buffer.from(await (await getImage(first)).arrayBuffer())).toEqual(
    Buffer.from(before),
  );
  await expect(
    contribute(parent, form({ action: "remove", id: first })),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    contribute(outsider, form({ action: "remove", id: first })),
  ).rejects.toMatchObject({ status: 409 });
  await contribute(teacher, form({ action: "remove", id: first }));
  expect((await getImage(first)).status).toBe(404);
  expect((await publicGroup("demo-lesson-2"))?.avatarId).toBeNull();
});
it("AVA approval retry recovers a pre-published orphan and cleanup preserves active files", async () => {
  const id = await upload();
  const row = await db.teacherContribution.findUniqueOrThrow({ where: { id } });
  await files().promote(row.fileKey!);
  await moderate(id);
  await moderate(id);
  await cleanAvatarFiles();
  expect((await getImage(id)).status).toBe(200);
  expect(await files().list("pending")).toEqual([]);
});
it("AVA failed file promotion never replaces approved reference", async () => {
  const first = await upload();
  await moderate(first);
  const second = await upload();
  const row = await db.teacherContribution.findUniqueOrThrow({
    where: { id: second },
  });
  await writeFile(
    path.join(root, "approved", row.fileKey + ".webp"),
    Buffer.from("synthetic-corruption"),
  );
  await expect(moderate(second)).rejects.toThrow();
  expect((await publicGroup("demo-lesson-2"))?.avatarId).toBe(first);
  await cleanAvatarFiles();
  await moderate(second);
  expect((await publicGroup("demo-lesson-2"))?.avatarId).toBe(second);
});
it("AVA concurrent retries create one revision and one file", async () => {
  const bytes = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const data = form({
    action: "upload",
    photo: new Blob([new Uint8Array(bytes)], { type: "image/png" }),
  });
  await Promise.all([contribute(teacher, data), contribute(teacher, data)]);
  expect(
    await db.teacherContribution.count({ where: { kind: "AVATAR" } }),
  ).toBe(1);
  await cleanAvatarFiles();
  expect((await files().list("pending")).length).toBe(1);
});
it("REV rejects missing enrollment, foreign enrollment, early review and unconfirmed lesson", async () => {
  const stranger = await fixture.user.create({
    data: {
      name: "Synthetic parent",
      phone: "+77000000005",
      email: "unrelated-parent@example.test",
      role: "PARENT",
      emailVerified: true,
    },
  });
  const strangerSession = await login(stranger.id, stranger.email);
  await expect(contribute(strangerSession, review())).rejects.toMatchObject({
    status: 403,
  });
  await expect(contribute(outsider, review())).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    contribute(parent, review({ enrollmentId: randomUUID() })),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    contribute(parent, review({ lessonConfirmed: "false" })),
  ).rejects.toThrow();
  await fixture.enrollment.update({
    where: { id: enrollmentId },
    data: { startedAt: new Date() },
  });
  await expect(contribute(parent, review())).rejects.toMatchObject({
    status: 403,
  });
});
it.each([1, 2, 3, 4, 5])(
  "REV accepts %i stars and requires moderation",
  async (stars) => {
    const id = await submitReview({ stars: String(stars) });
    expect((await publicGroup("demo-lesson-2"))?.reviewCount).toBe(0);
    await moderate(id);
    const group = await publicGroup("demo-lesson-2");
    expect(group?.reviewCount).toBe(1);
    expect(group?.ratingSum).toBe(stars);
  },
);
it("REV concurrent submissions and edited publication count once", async () => {
  const first = await submitReview({ stars: "1" });
  await moderate(first);
  await Promise.all([
    contribute(parent, review({ stars: "4" })),
    contribute(parent, review({ stars: "5" })),
  ]);
  expect(
    await db.teacherContribution.count({
      where: { kind: "REVIEW", status: "PENDING" },
    }),
  ).toBe(1);
  expect((await publicGroup("demo-lesson-2"))?.ratingSum).toBe(1);
  const pending = await db.teacherContribution.findFirstOrThrow({
    where: { kind: "REVIEW", status: "PENDING" },
  });
  await moderate(pending.id);
  expect((await publicGroup("demo-lesson-2"))?.reviewCount).toBe(1);
  await moderate(pending.id, "hide", "Персональные данные");
  expect((await publicGroup("demo-lesson-2"))?.reviewCount).toBe(0);
});
it("REV no deletion by teacher, own reply only, moderated reply does not affect rating", async () => {
  const id = await submitReview();
  await moderate(id);
  await expect(
    contribute(teacher, form({ action: "hide", id, reason: "Спам" })),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    contribute(outsider, form({ action: "reply", id, text: "Спасибо!" })),
  ).rejects.toMatchObject({ status: 403 });
  const data = form({ action: "reply", id, text: "Спасибо за отзыв!" });
  await contribute(teacher, data);
  await moderate(String(data.get("requestId")));
  expect((await publicGroup("demo-lesson-2"))?.ratingSum).toBe(5);
  const edit = form({
    action: "reply",
    id,
    text: "Спасибо за подробный отзыв!",
  });
  await contribute(teacher, edit);
  expect(
    await db.teacherContribution.count({
      where: { kind: "REPLY", status: "APPROVED" },
    }),
  ).toBe(1);
});
it("REV repeat report is idempotent and admin resolution is audited", async () => {
  const id = await submitReview();
  await moderate(id);
  const report = form({ action: "complain", id, reason: "Спам" });
  await Promise.all([contribute(teacher, report), contribute(teacher, report)]);
  expect(await db.contributionComplaint.count()).toBe(1);
  const complaint = await db.contributionComplaint.findFirstOrThrow();
  await contribute(admin, form({ action: "resolve", id: complaint.id }));
  expect(
    await db.auditEvent.count({
      where: { action: "CONTRIBUTION_COMPLAINT_RESOLVED" },
    }),
  ).toBe(1);
});
it("SEC CSRF and admin without verified MFA cannot mutate", async () => {
  const id = await submitReview();
  const headers = new Headers(parent);
  headers.set("origin", "https://attacker.invalid");
  await expect(contribute(headers, review())).rejects.toMatchObject({
    status: 403,
  });
  await fixture.session.updateMany({
    where: { user: { role: "ADMIN" } },
    data: { mfaVerifiedAt: null },
  });
  await expect(moderate(id)).rejects.toMatchObject({ status: 403 });
});
it("SEC markup, contacts and invalid scores rejected", async () => {
  const invalid: Record<string, string>[] = [
    { text: "<img src=x onerror=alert(1)> blah blah" },
    { text: "Напишите мне teacher@example.test" },
    { author: "+77771234567" },
    { stars: "0" },
    { stars: "6" },
  ];
  for (const extra of invalid)
    await expect(contribute(parent, review(extra))).rejects.toThrow();
});
it("SEC runtime can append but cannot rewrite review content, DELETE, TRUNCATE or DDL", async () => {
  const id = await submitReview();
  await expect(
    db.$executeRaw`UPDATE "TeacherContribution" SET body='changed' WHERE id=${id}`,
  ).rejects.toThrow();
  await expect(
    db.$executeRaw`DELETE FROM "TeacherContribution" WHERE id=${id}`,
  ).rejects.toThrow();
  await expect(
    db.$executeRawUnsafe('TRUNCATE "TeacherContribution"'),
  ).rejects.toThrow();
  await expect(
    db.$executeRawUnsafe(
      'ALTER TABLE "TeacherContribution" DISABLE TRIGGER contribution_guard',
    ),
  ).rejects.toThrow();
  await expect(
    db.teacherContribution.create({
      data: {
        kind: "REVIEW",
        teacherId,
        parentId,
        enrollmentId: randomUUID(),
        stars: 5,
        body: "Поддельное подтверждённое зачисление",
      },
    }),
  ).rejects.toThrow();
});
it("REV reminders queue once across retries and no-lesson complaints do not add votes", async () => {
  const before = await db.outboxMessage.count();
  await Promise.all([prepareReviewReminders(), prepareReviewReminders()]);
  expect(await db.outboxMessage.count()).toBe(before + 1);
  expect(
    await db.reviewReminder.count({ where: { parentId, teacherId } }),
  ).toBe(1);
  const concern = form({ action: "lesson-concern", id: enrollmentId });
  await Promise.all([contribute(parent, concern), contribute(parent, concern)]);
  expect(await db.lessonConcern.count()).toBe(1);
  expect((await publicGroup("demo-lesson-2"))?.reviewCount).toBe(0);
  expect(
    (await eligibleEnrollments(parentId))[0]?.opens.getTime(),
  ).toBeLessThan(Date.now());
  expect(await sendPendingMail()).toBeGreaterThan(0);
  expect(await db.outboxMessage.count({ where: { sentAt: null } })).toBe(0);
});
it("HTTP rejects oversized body before parsing and anonymous uploads", async () => {
  const large = await contributionPost(
    new Request(origin + "/api/contributions", {
      method: "POST",
      headers: parent,
      body: "x".repeat(17000),
    }),
  );
  expect(large.status).toBe(413);
  const anonymous = await contributionPost(
    new Request(origin + "/api/contributions", {
      method: "POST",
      headers: { Origin: origin },
      body: "x",
    }),
  );
  expect(anonymous.status).toBe(401);
});
it("HTTP one slow upload of an account does not take the slots of others", async () => {
  // Аудит безопасности 4 декабря 2026 года: четыре медленные загрузки одного аккаунта
  // занимали все четыре места, и остальные получали 429.
  const post = (headers: Headers, body: BodyInit) =>
    contributionPost(
      new Request(origin + "/api/contributions", {
        method: "POST",
        headers,
        body,
        duplex: "half",
      } as RequestInit),
    );
  let push!: ReadableStreamDefaultController<Uint8Array>;
  let reading!: () => void;
  const started = new Promise<"reading">((resolve) => {
    reading = () => resolve("reading");
  });
  // highWaterMark 0: pull() runs only when the route asks for the body, i.e. after it
  // took the account slot. Sending the second request earlier was a race: the second one
  // could take the slot first and the slow one got 429 instead (flaky "expected 400 to be
  // 429" on 4 December).
  const slow = post(
    parent,
    new ReadableStream<Uint8Array>(
      {
        start(controller) {
          push = controller;
        },
        pull() {
          reading();
        },
      },
      { highWaterMark: 0 },
    ),
  );
  expect(
    await Promise.race([started, slow.then((response) => response.status)]),
  ).toBe("reading");
  expect((await post(parent, "x")).status).toBe(429);
  for (let i = 0; i < 3; i++)
    expect((await post(teacher, "x")).status).not.toBe(429);
  push.enqueue(new TextEncoder().encode("x"));
  push.close();
  expect((await slow).status).toBe(400);
  expect((await post(parent, "x")).status).not.toBe(429);
});

it("REV different teacher allows another review; repeated enrollment in same teacher does not add vote", async () => {
  const first = await submitReview();
  await moderate(first);
  const otherTeacher = await fixture.user.findUniqueOrThrow({
    where: { email: "teacher-review@example.test" },
  });
  const group = await fixture.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-3" },
  });
  await fixture.group.update({
    where: { id: group.id },
    data: { teacherId: otherTeacher.id },
  });
  const relationship = await fixture.parentGroupRelationship.create({
    data: {
      parentId,
      groupId: group.id,
      agreedLessonTiyn: 300000n,
      agreedTimezone: "Asia/Almaty",
      termsAppliedAt: new Date(),
    },
  });
  const application = await fixture.application.create({
    data: {
      requestId: randomUUID(),
      relationshipId: relationship.id,
      revisionId: group.publishedRevisionId!,
      status: "APPROVED",
      decidedAt: new Date(),
      contactSharingVersion: "synthetic-test",
    },
  });
  const enrolled = await fixture.enrollment.create({
    data: {
      relationshipId: relationship.id,
      applicationId: application.id,
      startedAt: new Date(Date.now() - 15 * 86400000),
    },
  });
  const data = review({ enrollmentId: enrolled.id });
  await contribute(parent, data);
  await moderate(String(data.get("requestId")));
  expect(
    await db.teacherContribution.count({
      where: { kind: "REVIEW", parentId, status: "APPROVED" },
    }),
  ).toBe(2);
});
it("REV aggregate keeps exact integer total 19 for four approved ratings", async () => {
  const first = await submitReview();
  await moderate(first);
  const group = await fixture.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  await fixture.group.update({
    where: { id: group.id },
    data: { capacity: 10, externallyOccupiedSeats: 0 },
  });
  for (const [index, stars] of [5, 4, 5].entries()) {
    const email = "rating-" + index + "@example.test";
    const user = await fixture.user.create({
      data: {
        name: "Synthetic parent",
        phone: "+77000000005",
        email,
        role: "PARENT",
        emailVerified: true,
      },
    });
    const headers = await login(user.id, email);
    const application = await applicationCommand(headers, {
      action: "apply",
      groupId: group.id,
      revisionId: group.publishedRevisionId!,
      requestId: randomUUID(),
      educationLevelId: "",
      contactConsent: true,
    });
    await applicationCommand(teacher, {
      action: "approve",
      id: application.id!,
      version: 0,
    });
    const enrollment = await fixture.enrollment.update({
      where: { applicationId: application.id! },
      data: { startedAt: new Date(Date.now() - 15 * 86400000) },
    });
    const data = review({ enrollmentId: enrollment.id, stars: String(stars) });
    await contribute(headers, data);
    await moderate(String(data.get("requestId")));
  }
  const publicCard = await publicGroup("demo-lesson-2");
  expect(publicCard?.ratingSum).toBe(19);
  expect(publicCard?.reviewCount).toBe(4);
});
it("REV recorded first lesson anchors eligibility without commission payment", async () => {
  const enrollment = await fixture.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
  });
  await fixture.parentGroupRelationship.update({
    where: { id: enrollment.relationshipId },
    data: { agreedLessonTiyn: 300000n },
  });
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - 2);
  date.setUTCHours(0, 0, 0, 0);
  await db.commissionLesson.create({
    data: {
      relationshipId: enrollment.relationshipId,
      enrollmentId,
      localDate: date,
      startMinute: 600,
      priceTiyn: 300000n,
      priceSource: "ENROLLMENT_TERMS",
      conducted: true,
    },
  });
  await expect(contribute(parent, review())).rejects.toMatchObject({
    status: 403,
  });
  expect(await db.financeReceipt.count()).toBe(0);
});
it("REV existing owner identity never appears in public card DTO", async () => {
  const id = await submitReview();
  await moderate(id);
  const card = await publicGroup("demo-lesson-2");
  const serialized = JSON.stringify(card, (_, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  expect(serialized).not.toContain(parentId);
  expect(serialized).not.toContain(teacherId);
  expect(serialized).not.toContain("@example.test");
});
it("SEC email revocation and suspended account prohibit new reviews", async () => {
  await fixture.user.update({
    where: { id: parentId },
    data: { emailVerified: false },
  });
  await expect(contribute(parent, review())).rejects.toMatchObject({
    status: 401,
  });
  await fixture.user.update({
    where: { id: parentId },
    data: { emailVerified: true, suspended: true },
  });
  await expect(contribute(parent, review())).rejects.toMatchObject({
    status: 401,
  });
});
it("REV lesson concern: only ADMIN resolves it, once, with an audit record", async () => {
  await contribute(
    parent,
    form({ action: "lesson-concern", id: enrollmentId }),
  );
  const concern = await fixture.lessonConcern.findFirstOrThrow();
  expect(concern.resolvedAt).toBeNull();
  const resolve = form({ action: "resolve-lesson-concern", id: concern.id });
  for (const who of [parent, teacher, outsider])
    await expect(contribute(who, resolve)).rejects.toMatchObject({
      status: 403,
    });
  // A foreign enrollment cannot be reported.
  await expect(
    contribute(teacher, form({ action: "lesson-concern", id: enrollmentId })),
  ).rejects.toMatchObject({ status: 403 });
  await Promise.all([contribute(admin, resolve), contribute(admin, resolve)]);
  expect(
    (
      await fixture.lessonConcern.findUniqueOrThrow({
        where: { id: concern.id },
      })
    ).resolvedAt,
  ).not.toBeNull();
  expect(
    await fixture.auditEvent.count({
      where: { action: "LESSON_CONCERN_RESOLVED", targetId: concern.id },
    }),
  ).toBe(1);
});
