import { guard } from "./guard";
guard();
const { db } = await import("../src/lib/db");
const { createCatalogFixture } = await import("../scripts/catalog-fixture");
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
} finally {
  await db.$disconnect();
}
