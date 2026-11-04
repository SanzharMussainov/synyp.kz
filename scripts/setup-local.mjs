import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { parse } from "dotenv";
const dockerPath = ".env.docker";
const existing = existsSync(dockerPath) ? parse(readFileSync(dockerPath)) : {};
const values = {
  APP_NAME: "synyp.kz",
  POSTGRES_DB: "toptap_dev",
  RUNTIME_DB_PASSWORD: randomBytes(32).toString("hex"),
  MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  POSTGRES_USER: "toptap_dev",
  POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
  AUTH_SECRET: randomBytes(32).toString("hex"),
  MAIL_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  ...existing,
};
for (const name of ["RUNTIME_DB_PASSWORD", "MFA_ENCRYPTION_KEY"])
  if (!values[name]) values[name] = randomBytes(32).toString("hex");
if (!values.AUTH_SECRET) values.AUTH_SECRET = randomBytes(32).toString("hex");
if (!values.POSTGRES_PASSWORD)
  values.POSTGRES_PASSWORD = randomBytes(24).toString("hex");
if (!values.MAIL_ENCRYPTION_KEY)
  values.MAIL_ENCRYPTION_KEY = randomBytes(32).toString("hex");
writeFileSync(
  dockerPath,
  Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n") + "\n",
);
const local = existsSync(".env.local") ? parse(readFileSync(".env.local")) : {};
const app = {
  APP_NAME: values.APP_NAME,
  NEXT_TELEMETRY_DISABLED: "1",
  DATABASE_URL: `postgresql://synyp_runtime:${encodeURIComponent(values.RUNTIME_DB_PASSWORD)}@127.0.0.1:5433/${values.POSTGRES_DB}`,
  AUTH_SECRET: values.AUTH_SECRET,
  MAIL_ENCRYPTION_KEY: values.MAIL_ENCRYPTION_KEY,
  MFA_ENCRYPTION_KEY: values.MFA_ENCRYPTION_KEY,
  APP_ORIGIN: "http://127.0.0.1:3000",
  SMTP_MODE: "local",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1025",
  TEST_DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  ...local,
};
if (!app.MFA_ENCRYPTION_KEY) app.MFA_ENCRYPTION_KEY = values.MFA_ENCRYPTION_KEY;
if (!app.AUTH_SECRET) app.AUTH_SECRET = values.AUTH_SECRET;
if (!app.MAIL_ENCRYPTION_KEY)
  app.MAIL_ENCRYPTION_KEY = values.MAIL_ENCRYPTION_KEY;
if (!app.DATABASE_URL || app.DATABASE_URL.includes("REPLACE_LOCAL_PASSWORD"))
  app.DATABASE_URL = `postgresql://synyp_runtime:${encodeURIComponent(values.RUNTIME_DB_PASSWORD)}@127.0.0.1:5433/${values.POSTGRES_DB}`;
writeFileSync(
  ".env.local",
  Object.entries(app)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n") + "\n",
);
console.log(
  "Локальная конфигурация готова. Существующие значения сохранены; секреты не выводятся.",
);
