import { guard } from "./guard";
guard();
const { db } = await import("../tests/fixture-db");
const { createCatalogFixture } = await import("../scripts/catalog-fixture");
const { bootstrapAdmin } = await import("../src/modules/auth/bootstrap");
try {
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType", "RateLimitBucket", "AuditEvent", "OutboxMessage" CASCADE',
  );
  const fixture = await createCatalogFixture();
  const { seedTaxonomies } = await import("../src/modules/admin/taxonomy-seed");
  await db.$transaction(seedTaxonomies, { timeout: 30000 });
  const xssGroup = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  await db.groupRevision.update({
    where: { id: xssGroup.publishedRevisionId! },
    data: {
      description:
        'Синтетическая проверка <img id="qa-xss" src=x onerror="document.documentElement.dataset.qaXss=1">',
    },
  });
  // Keep isDemo=true. No manufactured real publication or approval workflow.
  await db.group.create({
    data: {
      teacherId: fixture.teacherId,
      slug: "qa-rejected",
      status: "REJECTED",
      isDemo: true,
      capacity: 4,
    },
  });
  // Use the protected server bootstrap; email is still verified through Mailpit/UI.
  // Creating an ADMIN is an operator action: the fixture (owner-level) connection.
  await bootstrapAdmin(
    "qa-admin@example.test",
    "Synthetic-QA-only-password-2026",
    db,
  );
} finally {
  await db.$disconnect();
}
