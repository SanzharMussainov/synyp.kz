import { config } from "dotenv";
import { defineConfig } from "prisma/config";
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
