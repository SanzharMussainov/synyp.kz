import { config } from "dotenv";
import { defineConfig } from "prisma/config";
// Local working credentials are loaded only when the operator explicitly selects them.
if (process.env.SYNYP_USE_LOCAL_MIGRATOR === "1")
  config({ path: ".env.migrate.local", quiet: true });

const url =
  process.env.MIGRATION_DATABASE_URL ||
  "postgresql://unused:unused@127.0.0.1:5432/unused";
// Development commands may reset or rewrite a schema; never run them against the main
// local database (or a copy with the same name). `migrate deploy` is not affected.
const command = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith("-"))
  .slice(0, 2)
  .join(" ");
if (
  ["migrate dev", "migrate reset", "db push"].includes(command) &&
  new URL(url).pathname === "/toptap_dev"
)
  throw new Error(
    `prisma ${command} против основной БД toptap_dev запрещён. Используйте отдельную пустую БД разработки (docs/SAFE_LOCAL_COMMANDS.md).`,
  );

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url },
});
