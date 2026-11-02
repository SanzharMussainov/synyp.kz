import { spawnSync } from "node:child_process";
const env = {
  ...process.env,
  DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  RUN_DB_TESTS: "1",
  AUTH_SECRET: "synthetic-test-secret-that-is-longer-than-32",
  MAIL_ENCRYPTION_KEY: "a".repeat(64),
  APP_ORIGIN: "http://127.0.0.1:3002",
  SITE_URL: "http://127.0.0.1:3002",
  CATALOG_DEMO_MODE: "false",
  DEPLOYMENT_ENV: "test",
  SMTP_MODE: "local",
};
for (const args of [
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  ["--import", "tsx", "scripts/catalog-http.ts"],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}
