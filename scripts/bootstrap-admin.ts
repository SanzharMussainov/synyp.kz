import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { bootstrapAdmin } from "../src/modules/auth/bootstrap";
import { db } from "../src/lib/db";
import { operatorClient } from "./operator-db";

let muted = false;
const output = new Writable({
  write(chunk, encoding, callback) {
    if (!muted) process.stdout.write(chunk, encoding);
    callback();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });
try {
  if (!process.stdin.isTTY)
    throw new Error("Требуется интерактивный терминал.");
  const email = await rl.question("Email первого администратора: ");
  process.stdout.write("Пароль (ввод скрыт, минимум 12 символов): ");
  muted = true;
  const password = await rl.question("");
  muted = false;
  process.stdout.write("\n");
  const operator = operatorClient();
  try {
    await bootstrapAdmin(email, password, operator);
  } finally {
    await operator.$disconnect();
  }
  console.log(
    "Администратор создан. Отправьте локальную очередь и подтвердите email, затем настройте второй фактор: npm run admin:operator -- enroll-mfa --email=<адрес>.",
  );
} catch {
  muted = false;
  console.error(
    "Администратор не создан: проверьте формат данных, конфигурацию и отсутствие существующего ADMIN. Приватные данные не выводятся.",
  );
  process.exitCode = 1;
} finally {
  rl.close();
  await db.$disconnect();
}
