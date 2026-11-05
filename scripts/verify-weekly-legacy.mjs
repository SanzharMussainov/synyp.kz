import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
const name = "synyp-legacy-verification-" + randomUUID();
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: "pipe",
  });
const run = (args, input) => docker(["exec", "-i", name, ...args], input);
const sql = (db, q) =>
  run(["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db], q)
    .toString()
    .trim();
const migrations = readdirSync("prisma/migrations", { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();
const apply = (db, n) =>
  sql(db, readFileSync("prisma/migrations/" + n + "/migration.sql"));
const source = "legacy_fixture",
  target = "restored_fixture";
docker([
  "run",
  "-d",
  "--name",
  name,
  "--network",
  "none",
  "--tmpfs",
  "/var/lib/postgresql/data",
  "-e",
  "POSTGRES_HOST_AUTH_METHOD=trust",
  "postgres:17-bookworm",
]);
let stage = "init";
try {
  run([
    "bash",
    "-ec",
    "for i in {1..60}; do pg_isready -q && break; sleep 1; done; sleep 2",
  ]);
  for (const db of [source, target]) run(["createdb", "-U", "postgres", db]);
  for (const m of migrations.filter((m) => m < "20261105")) apply(source, m);
  stage = "legacy finance fixture";
  sql(
    source,
    `BEGIN;
 INSERT INTO "User"(id,name,email,role,"updatedAt") VALUES ('t','Synthetic','t@example.test','TEACHER',now()),('p','Synthetic','p@example.test','PARENT',now());
 INSERT INTO "Group"(id,"teacherId") VALUES ('g','t');
 INSERT INTO "ParentGroupRelationship"(id,"parentId","groupId","commissionRateBps","qualifyingMonthLimit") VALUES ('r','p','g',1000,3);
 INSERT INTO "FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ('s','t','2026-01',250000,'synthetic-admin');
 INSERT INTO "FinanceLine"(id,"statementId","relationshipId","serviceMonth","netTiyn","targetTiyn","previousTiyn","amountTiyn","rateBps","monthLimit","qualifyingPosition") VALUES ('l','s','r','2026-01',2500000,250000,0,250000,1000,3,1);
 INSERT INTO "FinanceTransfer"(id,"statementId","amountTiyn","paymentDate") VALUES ('transfer','s',300000,'2026-02-01');
 INSERT INTO "FinanceReceipt"(id,"transferId","bankReference","amountTiyn","actorId") VALUES ('receipt','transfer','SYNTHETIC',300000,'synthetic-admin');
 INSERT INTO "FinanceCredit"(id,"teacherId","amountTiyn","receiptId") VALUES ('credit','t',300000,'receipt');
 INSERT INTO "FinanceAllocation"(id,"creditId","statementId","amountTiyn") VALUES ('allocation','credit','s',250000);
 COMMIT`,
  );
  const cols = readFileSync(
    "ops/postgres/original-columns.sql",
    "utf8",
  ).replace(/CASE WHEN c\.relname='_prisma_migrations'.*? END\)/, "'' )");
  const queries = sql(source, cols),
    before = sql(source, queries);
  stage = "restore and upgrade";
  const dump = run(["pg_dump", "-Fc", "-U", "postgres", "-d", source]);
  run(["pg_restore", "--exit-on-error", "-U", "postgres", "-d", target], dump);
  for (const m of migrations.filter((m) => m >= "20261105")) apply(target, m);
  if (
    sql(target, queries) !== before ||
    sql(target, 'SELECT tariff FROM "ParentGroupRelationship"') !==
      "LEGACY_THREE_MONTH_PERCENT" ||
    sql(target, 'SELECT tariff FROM "FinanceLine"') !==
      "LEGACY_THREE_MONTH_PERCENT"
  )
    throw Error();
  console.log(
    "PASS restored paid legacy statement, immutable line, receipt, credit and allocation; all original fields identical",
  );
} catch {
  console.error("FAIL at", stage);
  process.exitCode = 1;
} finally {
  docker(["rm", "-f", name]);
}
