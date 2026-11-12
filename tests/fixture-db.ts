import { PrismaClient } from "../src/generated/prisma/client";
import { SerialPrismaPg } from "../src/lib/serial-pg";
const url = new URL(process.env.FIXTURE_DATABASE_URL || "about:blank");
if (
  process.env.RUN_DB_TESTS !== "1" ||
  url.hostname !== "127.0.0.1" ||
  url.port !== "5434" ||
  url.pathname !== "/synyp_test" ||
  url.username !== "synyp_test"
)
  throw Error("Fixture connection restricted to synyp_test");
export const db = new PrismaClient({
  adapter: new SerialPrismaPg({ connectionString: url.href }),
  log: [],
});
