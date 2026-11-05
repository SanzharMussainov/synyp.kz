import { execFileSync } from "node:child_process";

const env = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  DEPLOYMENT_ENV: "test",
  TEST_DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  DATABASE_URL: "postgresql://unavailable@127.0.0.1:5434/synyp_test",
  SYNYP_USE_LOCAL_MIGRATOR: "0",
};
delete env.MIGRATION_DATABASE_URL;
for (const script of [
  "test:env",
  "db:generate",
  "typecheck",
  "lint",
  "build",
  "test",
  "test:e2e",
]) {
  execFileSync(process.execPath, [process.env.npm_execpath, "run", script], {
    env,
    stdio: "inherit",
  });
}
