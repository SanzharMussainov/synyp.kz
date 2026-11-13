// Trusted administrative tool for financial decisions (migration 202611110001).
// Runs on the administrator's machine, never inside the public application:
//   npm run finance:admin -- reviews   --email=<administrator>   (declaration decisions)
//   npm run finance:admin -- transfers --email=<administrator>   (bank receipts)
//   npm run finance:admin -- actions   --email=<administrator>   (close dispute, cancel statement)
//   npm run finance:admin -- revisions --email=<administrator>   (first commission week)
//   npm run finance:admin -- issue     --email=<administrator>   (issue statements)
//   npm run finance:admin -- all       --email=<administrator>   (everything, one code)
// Lists the decisions requested in the admin panel, shows each snapshot computed by the
// database, and confirms the whole batch with one fresh TOTP code. Each command needs
// its own code (a TOTP step is spent once); "all" shows every kind and confirms them
// together with one code (migration 202611130005). For "issue" the lines are calculated here
// with the project's calculation() and checked line by line by the database.
// Connection: FINANCE_ADMIN_DATABASE_URL (environment or .env.finance-admin.local),
// role synyp_finance_admin. A non-test database also needs --confirm-database=<name>.
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parse } from "dotenv";
import pg from "pg";
import { classifyDatabase } from "../src/lib/db-target";
import {
  confirmReviews,
  describeReview,
  listPendingReviews,
} from "../src/admin-tools/review-confirm";
import {
  confirmTransfers,
  describeTransfer,
  listPendingTransfers,
} from "../src/admin-tools/transfer-confirm";
import {
  confirmStatementActions,
  describeStatementAction,
  listPendingStatementActions,
} from "../src/admin-tools/statement-action-confirm";
import {
  confirmWeekRevisions,
  describeWeekRevision,
  listPendingWeekRevisions,
} from "../src/admin-tools/week-revision-confirm";
import {
  confirmStatementIssues,
  describeStatementIssue,
  issuePrisma,
  prepareStatementIssues,
  type PendingStatementIssue,
} from "../src/admin-tools/statement-issue-confirm";
import {
  confirmAll,
  describeCombined,
  listAllPending,
  type CombinedItem,
} from "../src/admin-tools/combined-confirm";
import type { PendingReview } from "../src/admin-tools/review-confirm";

// Set once the target is checked; "issue" opens a second, read-only connection with it.
let databaseUrl = "";

// One kind of decision per run. The three request shapes are identical; only the
// database functions and the description differ.
const kinds = {
  reviews: {
    list: listPendingReviews,
    describe: describeReview,
    confirm: (
      c: pg.Client,
      actorEmail: string,
      code: string,
      items: PendingReview[],
    ) => confirmReviews(c, { actorEmail, code, reviews: items }),
  },
  transfers: {
    list: listPendingTransfers,
    describe: describeTransfer,
    confirm: (
      c: pg.Client,
      actorEmail: string,
      code: string,
      items: PendingReview[],
    ) => confirmTransfers(c, { actorEmail, code, transfers: items }),
  },
  actions: {
    list: listPendingStatementActions,
    describe: describeStatementAction,
    confirm: (
      c: pg.Client,
      actorEmail: string,
      code: string,
      items: PendingReview[],
    ) => confirmStatementActions(c, { actorEmail, code, actions: items }),
  },
  revisions: {
    list: listPendingWeekRevisions,
    describe: describeWeekRevision,
    confirm: (
      c: pg.Client,
      actorEmail: string,
      code: string,
      items: PendingReview[],
    ) => confirmWeekRevisions(c, { actorEmail, code, revisions: items }),
  },
  issue: {
    list: async (c: pg.Client) => {
      const prisma = issuePrisma(databaseUrl);
      try {
        const { ready, refused } = await prepareStatementIssues(c, prisma);
        for (const r of refused)
          console.log(
            `Запрос ${r.requestId} (${JSON.stringify(r.teacherName)}, ${r.billingMonth}) не подготовлен: ${JSON.stringify(r.reason)}. Запросите ведомость в панели заново.\n`,
          );
        return ready as unknown as PendingReview[];
      } finally {
        await prisma.$disconnect();
      }
    },
    describe: (r: PendingReview) =>
      describeStatementIssue(r as unknown as PendingStatementIssue),
    confirm: (
      c: pg.Client,
      actorEmail: string,
      code: string,
      items: PendingReview[],
    ) => confirmStatementIssues(c, { actorEmail, code, issues: items }),
  },
  all: {
    list: async (c: pg.Client) => {
      const prisma = issuePrisma(databaseUrl);
      try {
        const { items, refused, deferred } = await listAllPending(c, prisma);
        for (const r of refused)
          console.log(
            `Выпуск ${r.requestId} (${JSON.stringify(r.teacherName)}, ${r.billingMonth}) не подготовлен: ${JSON.stringify(r.reason)}. Запросите ведомость в панели заново.\n`,
          );
        for (const r of deferred)
          console.log(
            `Выпуск ${r.requestId} (${JSON.stringify(r.teacherName)}, ${r.billingMonth}) будет показан после подтверждения остальных решений этого преподавателя.\n`,
          );
        return items as unknown as PendingReview[];
      } finally {
        await prisma.$disconnect();
      }
    },
    describe: (r: PendingReview) =>
      describeCombined(r as unknown as CombinedItem),
    confirm: (
      c: pg.Client,
      actorEmail: string,
      code: string,
      items: PendingReview[],
    ) =>
      confirmAll(c, {
        actorEmail,
        code,
        items: items as unknown as CombinedItem[],
      }),
  },
};

const option = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [command] = process.argv.slice(2);
let client: pg.Client | undefined;
try {
  if (!command || !Object.hasOwn(kinds, command))
    throw new Error(
      "Команды: all, reviews, transfers, actions, revisions или issue, --email=<адрес>.",
    );
  const email = option("email");
  if (!email) throw new Error("Укажите --email=<адрес администратора>.");
  if (!process.stdin.isTTY)
    throw new Error("Требуется интерактивный терминал.");
  const url =
    process.env.FINANCE_ADMIN_DATABASE_URL ||
    (existsSync(".env.finance-admin.local")
      ? parse(readFileSync(".env.finance-admin.local"))
          .FINANCE_ADMIN_DATABASE_URL
      : undefined);
  const target = classifyDatabase(url);
  if (target.kind === "invalid")
    throw new Error("Задайте FINANCE_ADMIN_DATABASE_URL.");
  if (target.kind !== "isolated-test") {
    if (new URL(url!).username !== "synyp_finance_admin")
      throw new Error("Используйте роль synyp_finance_admin.");
    if (option("confirm-database") !== target.database)
      throw new Error(
        `Цель ${target.label}. Повторите с --confirm-database=${target.database}.`,
      );
  }
  databaseUrl = url!;
  client = new pg.Client({ connectionString: url });
  await client.connect();
  const kind = kinds[command as keyof typeof kinds];
  const pending = await kind.list(client);
  if (!pending.length) {
    console.log("Запросов на решение нет.");
  } else {
    console.log(`Подключение: ${target.label}. Запросов: ${pending.length}.\n`);
    for (const r of pending) console.log(kind.describe(r) + "\n");
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const answer = await rl.question(
      `Подтвердить ровно эти ${pending.length} решений? Введите «да»: `,
    );
    if (answer.trim().toLowerCase() !== "да") {
      rl.close();
      console.log("Ничего не изменено.");
    } else {
      const code = (await rl.question("Код TOTP (6 цифр): ")).trim();
      rl.close();
      const result = await kind.confirm(client, email, code, pending);
      if (result.status === "CONFIRMED")
        console.log(`Решения записаны, пакет ${result.batchId}.`);
      else
        throw new Error(
          result.status === "LOCKED"
            ? "Второй фактор временно заблокирован."
            : "Неверный или уже использованный код.",
        );
    }
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Операция не выполнена.",
  );
  process.exitCode = 1;
} finally {
  await client?.end();
}
