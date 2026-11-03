import { spawnSync } from "node:child_process";
const env = {
  ...process.env,
  DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  RUN_DB_TESTS: "1",
};
for (const mode of ["sequential", "parallel", "relations"]) {
  console.log(`CASE ${mode}`);
  const r = spawnSync(
    process.execPath,
    [
      "--trace-deprecation",
      "--import",
      "tsx",
      "scripts/trace-pg-case.ts",
      mode,
    ],
    { env, stdio: "inherit", windowsHide: true },
  );
  if (r.status !== 0) process.exit(r.status || 1);
}
