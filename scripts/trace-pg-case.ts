import { db } from "../src/lib/db";
if (
  process.env.RUN_DB_TESTS !== "1" ||
  process.env.DATABASE_URL !==
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test"
)
  throw new Error("Только test-db.");
const mode = process.argv[2];
try {
  if (mode === "sequential")
    await db.$transaction(async (tx) => {
      await tx.user.count();
      await tx.account.count();
      await tx.consentRecord.count();
    });
  else if (mode === "parallel")
    await db.$transaction(async (tx) => {
      await Promise.all([
        tx.user.count(),
        tx.account.count(),
        tx.consentRecord.count(),
        tx.teacherProfile.count(),
      ]);
    });
  else if (mode === "relations")
    await db.$transaction(async (tx) => {
      await tx.user.findFirst({
        include: {
          accounts: true,
          consents: true,
          teacherProfile: true,
          sessions: true,
        },
      });
    });
  else throw new Error("Неизвестный режим.");
  console.log(`Completed pg probe: ${mode}`);
} finally {
  await db.$disconnect();
}
