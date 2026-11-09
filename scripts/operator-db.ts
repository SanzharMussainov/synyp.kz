// Operator connection for administrator management (scripts/admin-operator.ts,
// scripts/bootstrap-admin.ts). Uses the migrator role, which works as synyp_owner: the
// only application-level role that may create administrators and enrol MFA
// (migration 202611090002). The shared runtime role is never used here.
//
// Target: MIGRATION_DATABASE_URL (environment or .env.migrate.local). Anything other
// than the isolated synyp_test requires --confirm-database=<name> on the command line.
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { classifyDatabase } from "../src/lib/db-target";

export function operatorClient(argv = process.argv.slice(2)) {
  const fromFile = existsSync(".env.migrate.local")
    ? parse(readFileSync(".env.migrate.local")).MIGRATION_DATABASE_URL
    : undefined;
  const url = process.env.MIGRATION_DATABASE_URL || fromFile;
  const target = classifyDatabase(url);
  if (target.kind === "invalid")
    throw new Error("Задайте MIGRATION_DATABASE_URL оператора.");
  const confirmed = argv.find((a) => a.startsWith("--confirm-database="));
  if (
    target.kind !== "isolated-test" &&
    confirmed !== "--confirm-database=" + target.database
  )
    throw new Error(
      `Цель ${target.label} не тестовая. Повторите с --confirm-database=${target.database} только с разрешения владельца.`,
    );
  console.error(`Операторское подключение: ${target.label}.`);
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}
