import { execFileSync } from "node:child_process";

const env = {
  ...process.env,
  // Compose parses the whole file. Only the two explicitly named test services are started.
  POSTGRES_PASSWORD: "unused-test-placeholder",
  RUNTIME_DB_PASSWORD: "unused-test-placeholder",
  AUTH_SECRET: "unused-test-placeholder",
  MAIL_ENCRYPTION_KEY: "unused-test-placeholder",
};
execFileSync(
  "docker",
  [
    "--context",
    "desktop-linux",
    "compose",
    "-p",
    "toptap-dev",
    "-f",
    "compose.yaml",
    "-f",
    "compose.local.yaml",
    "up",
    "-d",
    "--no-deps",
    "--no-recreate",
    "--wait",
    "test-db",
    "mailpit",
  ],
  { env, stdio: "inherit" },
);
