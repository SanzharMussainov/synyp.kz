// Trusted administrative tool for financial decisions (migration 202611110001).
// Runs on the administrator's machine, never inside the public application:
//   npm run finance:admin -- reviews   --email=<administrator>   (declaration decisions)
//   npm run finance:admin -- transfers --email=<administrator>   (bank receipts)
// Lists the decisions requested in the admin panel, shows each snapshot computed by the
// database, and confirms the whole batch with one fresh TOTP code. Each command needs
// its own code (a TOTP step is spent once).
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

const option = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [command] = process.argv.slice(2);
let client: pg.Client | undefined;
try {
  if (command !== "reviews" && command !== "transfers")
    throw new Error("Команды: reviews или transfers, --email=<адрес>.");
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
  client = new pg.Client({ connectionString: url });
  await client.connect();
  // One kind of decision per run: the pair of functions below is the whole difference.
  const kind =
    command === "reviews"
      ? {
          list: () => listPendingReviews(client!),
          describe: describeReview,
          confirm: (
            code: string,
            items: Awaited<ReturnType<typeof listPendingReviews>>,
          ) =>
            confirmReviews(client!, {
              actorEmail: email,
              code,
              reviews: items,
            }),
        }
      : {
          list: () => listPendingTransfers(client!),
          describe: describeTransfer,
          confirm: (
            code: string,
            items: Awaited<ReturnType<typeof listPendingTransfers>>,
          ) =>
            confirmTransfers(client!, {
              actorEmail: email,
              code,
              transfers: items,
            }),
        };
  const pending = await kind.list();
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
      const result = await kind.confirm(code, pending);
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
