import { guard } from "./guard";
guard();
const { db } = await import("../src/lib/db");
const { createCatalogFixture } = await import("../scripts/catalog-fixture");
const { bootstrapAdmin } = await import("../src/modules/auth/bootstrap");
try {
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType", "RateLimitBucket", "AuditEvent", "OutboxMessage" CASCADE',
  );
  const fixture = await createCatalogFixture();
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
  await bootstrapAdmin(
    "qa-admin@example.test",
    "Synthetic-QA-only-password-2026",
  );
} finally {
  await db.$disconnect();
}
