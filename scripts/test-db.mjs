import { setupRoles } from "./security-test-env.mjs";
import { spawnSync } from "node:child_process";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
const url = new URL(
  process.env.TEST_DATABASE_URL ||
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
);
if (
  url.pathname !== "/synyp_test" ||
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  url.port !== "5434"
)
  throw new Error(
    "Разрешена только локальная изолированная synyp_test на порту 5434.",
  );
const env = {
  ...process.env,
  DATABASE_URL: url.href,
  TEST_DATABASE_URL: url.href,
  RUN_DB_TESTS: "1",
  AUTH_SECRET: "synthetic-test-secret-that-is-longer-than-32",
  MAIL_ENCRYPTION_KEY: "a".repeat(64),
  APP_ORIGIN: "http://127.0.0.1:3000",
  // .env.local выше задаёт адрес локального сайта (3001): канонические адреса в тестах
  // строятся от SITE_URL, поэтому он закреплён, как APP_ORIGIN.
  SITE_URL: "http://127.0.0.1:3000",
  SMTP_MODE: "local",
};
// Vitest plays the trusted administrative tool as well (tests/review-confirm-helper.ts).
env.FINANCE_ADMIN_DATABASE_URL = (await setupRoles(env)).financeAdminUrl;
for (const args of [
  ["node_modules/vitest/vitest.mjs", "run", ...process.argv.slice(2)],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}
