import os from "node:os";
import path from "node:path";
import { mkdtemp } from "node:fs/promises";
import { setupRoles } from "./security-test-env.mjs";
import { spawnSync } from "node:child_process";
// Fixed isolation boundary: never inherit a working DATABASE_URL or .env.local.
const env = {
  ...process.env,
  DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  SYNYP_AVATAR_ROOT: await mkdtemp(
    path.join(os.tmpdir(), "synyp-e2e-avatars-"),
  ),
  RUN_DB_TESTS: "1",
  AUTH_SECRET: "synthetic-test-secret-that-is-longer-than-32",
  MAIL_ENCRYPTION_KEY: "a".repeat(64),
  APP_ORIGIN: "http://127.0.0.1:3003",
  SITE_URL: "http://127.0.0.1:3003",
  CATALOG_DEMO_MODE: "true",
  DEPLOYMENT_ENV: "test",
  SMTP_MODE: "local",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1025",
};
// Given to the Playwright runner only; e2e/server.ts removes it for the Next.js server.
env.FINANCE_ADMIN_DATABASE_URL = (await setupRoles(env)).financeAdminUrl;
for (const args of [
  ["--import", "tsx", "e2e/setup.ts"],
  ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)],
]) {
  const result = spawnSync(process.execPath, args, {
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
