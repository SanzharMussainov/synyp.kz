import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const appRequire = createRequire(resolve("package.json"));
const config = appRequire("dotenv").parse(
  readFileSync(process.env.SYNYP_CONFIG_FILE),
);
const database = new URL(config.DATABASE_URL);
if (
  config.APP_ORIGIN !== "http://127.0.0.1:3001" ||
  !["postgresql:", "postgres:"].includes(database.protocol) ||
  database.host !== "127.0.0.1:5433" ||
  database.pathname !== "/toptap_dev" ||
  database.username !== "synyp_runtime" ||
  !database.password ||
  database.search ||
  database.hash
)
  throw Error("Expected the local runtime connection and loopback origin.");
for (const key of [
  "MIGRATION_DATABASE_URL",
  "TEST_DATABASE_URL",
  "FIXTURE_DATABASE_URL",
  "RUNTIME_DB_PASSWORD",
  "POSTGRES_PASSWORD",
  "PRODUCTION_APPROVED",
])
  delete process.env[key];
for (const key of [
  "DATABASE_URL",
  "AUTH_SECRET",
  "MFA_ENCRYPTION_KEY",
  "MAIL_ENCRYPTION_KEY",
  "APP_ORIGIN",
  "APP_NAME",
  "SMTP_MODE",
  "SMTP_HOST",
  "SMTP_PORT",
  "CATALOG_DEMO_MODE",
  "SUPPORT_EMAIL",
]) {
  if (config[key] !== undefined) process.env[key] = config[key];
}
Object.assign(process.env, {
  NODE_ENV: "production",
  DEPLOYMENT_ENV: "local",
  NEXT_TELEMETRY_DISABLED: "1",
  SITE_URL: config.APP_ORIGIN,
});
const cli = appRequire.resolve("next/dist/bin/next");
process.argv = [
  process.execPath,
  cli,
  "start",
  "--hostname",
  "127.0.0.1",
  "--port",
  "3001",
];
appRequire(cli);
