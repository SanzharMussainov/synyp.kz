// Isolated HTTP auth smoke. Never inherits .env.local or a working DATABASE_URL:
// fixed synyp_test on 127.0.0.1:5434 and a dedicated Next.js server on 127.0.0.1:3002.
// Needs a production build of the current branch made with a test DATABASE_URL.
import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { setupRoles } from "./security-test-env.mjs";

if (!existsSync(".next/BUILD_ID"))
  throw new Error(
    "Нет сборки .next. Соберите приложение с тестовой БД (как в npm run test:all), затем повторите.",
  );
const origin = "http://127.0.0.1:3002";
const env = {
  ...process.env,
  DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  SYNYP_AVATAR_ROOT: await mkdtemp(
    path.join(os.tmpdir(), "synyp-http-avatars-"),
  ),
  SYNYP_USE_LOCAL_MIGRATOR: "0",
  RUN_DB_TESTS: "1",
  AUTH_SECRET: "synthetic-test-secret-that-is-longer-than-32",
  MAIL_ENCRYPTION_KEY: "a".repeat(64),
  APP_ORIGIN: origin,
  SITE_URL: origin,
  CATALOG_DEMO_MODE: "false",
  DEPLOYMENT_ENV: "test",
  SMTP_MODE: "local",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1025",
};
delete env.MIGRATION_DATABASE_URL;
await setupRoles(env);
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3002",
  ],
  {
    env: {
      ...env,
      FIXTURE_DATABASE_URL: "",
      TEST_DATABASE_URL: "",
      MIGRATION_DATABASE_URL: "",
    },
    stdio: "ignore",
    windowsHide: true,
  },
);
let status = 1;
try {
  let ready = false;
  for (let i = 0; i < 60 && !ready && server.exitCode === null; i++) {
    try {
      ready = (await fetch(origin + "/login")).ok;
    } catch {}
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error("Тестовый Next.js на 127.0.0.1:3002 не запущен.");
  status =
    spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/http-auth-smoke.ts"],
      { env, stdio: "inherit", windowsHide: true },
    ).status ?? 1;
} finally {
  server.kill();
}
process.exit(status);
