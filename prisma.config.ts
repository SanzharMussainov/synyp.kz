import { config } from "dotenv";
import { defineConfig } from "prisma/config";
// Local working credentials are loaded only when the operator explicitly selects them.
if (process.env.SYNYP_USE_LOCAL_MIGRATOR === "1")
  config({ path: ".env.migrate.local", quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url:
      process.env.MIGRATION_DATABASE_URL ||
      "postgresql://unused:unused@127.0.0.1:5432/unused",
  },
});
