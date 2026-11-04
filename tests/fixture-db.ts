import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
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
  adapter: new PrismaPg({ connectionString: url.href }),
  log: [],
});
