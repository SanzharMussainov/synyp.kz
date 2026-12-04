// Synthetic catalog for `npm run test:load` (scripts/test-load.mjs): only synyp_test:5434.
// Many published groups, teachers, parents, applications and participations, so that the
// catalog queries see a realistic amount of rows. Every name, email and phone is made up.
import { randomUUID } from "node:crypto";
import { guard } from "../e2e/guard";

guard();
const { db } = await import("../tests/fixture-db");
const { createCatalogFixture } = await import("./catalog-fixture");
const { seedTaxonomies } = await import("../src/modules/admin/taxonomy-seed");
const { CONTACT_SHARING_VERSION } =
  await import("../src/modules/applications/service");

const TEACHERS = Number(process.env.LOAD_TEACHERS || 300);
const GROUPS = Number(process.env.LOAD_GROUPS || 3000);
const PARENTS = Number(process.env.LOAD_PARENTS || 5000);
const RELATIONSHIPS = Number(process.env.LOAD_RELATIONSHIPS || 20000);
const CHUNK = 1000;

async function chunked<T>(rows: T[], insert: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK)
    await insert(rows.slice(i, i + CHUNK));
}
const phone = (n: number) => "+7700" + String(1000000 + n).slice(-7);

try {
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType", "RateLimitBucket", "AuditEvent", "OutboxMessage" CASCADE',
  );
  await createCatalogFixture();
  await db.$transaction(seedTaxonomies, { timeout: 60000 });
  const subjects = await db.subject.findMany({ select: { id: true } });
  const cities = await db.city.findMany({ select: { id: true } });
  const levels = await db.educationLevel.findMany({ select: { id: true } });
  const now = Date.now();

  const teachers = Array.from({ length: TEACHERS }, (_, i) => ({
    id: randomUUID(),
    revisionId: randomUUID(),
    i,
  }));
  await chunked(teachers, (part) =>
    db.user.createMany({
      data: part.map((t) => ({
        id: t.id,
        name: "Synthetic load teacher",
        email: `load-teacher-${t.i}@example.test`,
        phone: phone(t.i),
        role: "TEACHER" as const,
        emailVerified: true,
      })),
    }),
  );
  await chunked(teachers, (part) =>
    db.teacherProfile.createMany({
      data: part.map((t) => ({
        userId: t.id,
        displayName: `Load teacher ${t.i}`,
        slug: `load-teacher-${t.i}`,
      })),
    }),
  );
  await chunked(teachers, (part) =>
    db.teacherProfileRevision.createMany({
      data: part.map((t) => ({
        id: t.revisionId,
        profileId: t.id,
        displayName: `Преподаватель ${t.i}`,
        biography:
          "Синтетический профиль для нагрузочной проверки каталога. Это не реальный преподаватель и не настоящее предложение.",
        status: "APPROVED" as const,
        approvedAt: new Date(now),
      })),
    }),
  );
  await db.$executeRaw`UPDATE "TeacherProfile" p SET "publishedRevisionId" = r."id"
    FROM "TeacherProfileRevision" r WHERE r."profileId" = p."userId" AND p."slug" LIKE 'load-teacher-%'`;

  const groups = Array.from({ length: GROUPS }, (_, i) => ({
    id: randomUUID(),
    revisionId: randomUUID(),
    teacherId: teachers[i % TEACHERS]!.id,
    offline: i % 2 === 1,
    i,
  }));
  await chunked(groups, (part) =>
    db.group.createMany({
      data: part.map((g) => ({
        id: g.id,
        teacherId: g.teacherId,
        slug: `load-group-${g.i}`,
        status: "PUBLISHED" as const,
        capacity: 12,
        externallyOccupiedSeats: g.i % 3,
        publishedAt: new Date(now - g.i * 60000),
      })),
    }),
  );
  await chunked(groups, (part) =>
    db.groupRevision.createMany({
      data: part.map((g) => ({
        id: g.revisionId,
        groupId: g.id,
        title: `Синтетическая группа ${g.i}: практика в небольшой группе`,
        description:
          "Синтетическая карточка для нагрузочной проверки. Участники разбирают примеры и практикуются вместе. Это не предложение реальных услуг.",
        subjectId: subjects[g.i % subjects.length]!.id,
        levelId: levels[g.i % levels.length]!.id,
        format: g.offline ? ("OFFLINE" as const) : ("ONLINE" as const),
        cityId: g.offline ? cities[g.i % cities.length]!.id : null,
        venue: g.offline ? "Синтетическая учебная аудитория" : null,
        teachingLanguage: g.i % 3 === 0 ? "Казахский" : "Русский",
        startDate: new Date("2027-02-01T00:00:00Z"),
        monthlyPriceTiyn: BigInt(8000 + (g.i % 40) * 1000) * 100n,
        trialLesson: g.i % 5 === 0,
        status: "APPROVED" as const,
        approvedAt: new Date(now),
      })),
    }),
  );
  await chunked(groups, (part) =>
    db.groupSchedule.createMany({
      data: part.flatMap((g) => [
        {
          revisionId: g.revisionId,
          weekday: (g.i % 7) + 1,
          startMinute: 540 + (g.i % 12) * 60,
          endMinute: 600 + (g.i % 12) * 60,
        },
        {
          revisionId: g.revisionId,
          weekday: ((g.i + 3) % 7) + 1,
          startMinute: 540 + (g.i % 12) * 60,
          endMinute: 600 + (g.i % 12) * 60,
        },
      ]),
    }),
  );
  await db.$executeRaw`UPDATE "Group" g SET "publishedRevisionId" = r."id"
    FROM "GroupRevision" r WHERE r."groupId" = g."id" AND g."slug" LIKE 'load-group-%'`;

  const parents = Array.from({ length: PARENTS }, (_, i) => ({
    id: randomUUID(),
    i,
  }));
  await chunked(parents, (part) =>
    db.user.createMany({
      data: part.map((p) => ({
        id: p.id,
        name: "Synthetic load parent",
        email: `load-parent-${p.i}@example.test`,
        phone: phone(100000 + p.i),
        role: "PARENT" as const,
        emailVerified: true,
      })),
    }),
  );
  // Parent i applies to groups i, i+PARENTS, ... (no duplicates while
  // RELATIONSHIPS <= PARENTS * GROUPS). About half the groups get up to 4 participants.
  const relationships = Array.from({ length: RELATIONSHIPS }, (_, k) => {
    const g = groups[(k * 7) % GROUPS]!;
    return {
      id: randomUUID(),
      applicationId: randomUUID(),
      parentId: parents[k % PARENTS]!.id,
      group: g,
      active: k % 5 < 2 && g.i % 2 === 0,
      k,
    };
  });
  const seen = new Set<string>();
  const unique = relationships.filter((r) => {
    const key = r.parentId + r.group.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  await chunked(unique, (part) =>
    db.parentGroupRelationship.createMany({
      data: part.map((r) => ({
        id: r.id,
        parentId: r.parentId,
        groupId: r.group.id,
      })),
    }),
  );
  await chunked(unique, (part) =>
    db.application.createMany({
      data: part.map((r) => ({
        id: r.applicationId,
        requestId: randomUUID(),
        relationshipId: r.id,
        revisionId: r.group.revisionId,
        status: r.active ? ("APPROVED" as const) : ("PENDING" as const),
        version: r.active ? 1 : 0,
        contactSharingVersion: CONTACT_SHARING_VERSION,
        decidedAt: r.active ? new Date(now) : null,
      })),
    }),
  );
  await chunked(
    unique.filter((r) => r.active),
    (part) =>
      db.enrollment.createMany({
        data: part.map((r) => ({
          relationshipId: r.id,
          applicationId: r.applicationId,
        })),
      }),
  );
  await db.$executeRawUnsafe("ANALYZE");
  const counts = {
    groups: await db.group.count({ where: { status: "PUBLISHED" } }),
    relationships: await db.parentGroupRelationship.count(),
    enrollments: await db.enrollment.count(),
    applications: await db.application.count(),
  };
  console.log("Синтетические данные нагрузки:", JSON.stringify(counts));
} finally {
  await db.$disconnect();
}
