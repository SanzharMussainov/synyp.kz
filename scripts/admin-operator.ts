// Operator commands for administrator accounts (migration 202611090002). Run in an
// interactive terminal of the machine that holds the migrator credentials:
//   npm run admin:operator -- status      --email=<address>
//   npm run admin:operator -- enroll-mfa  --email=<address>
//   npm run admin:operator -- reset-mfa   --email=<address>
//   npm run admin:operator -- set-role    --email=<address> --role=ADMIN|TEACHER|PARENT
//   npm run admin:operator -- set-password --email=<address>   (hidden prompt, ADMIN only)
// enroll-mfa prints the authenticator secret and ten recovery codes once, on this
// terminal only; they are never written to files or logs and the database keeps only the
// secret (unreadable to the application role) and SHA-256 hashes of the codes.
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { newFactor, otpauthUri } from "../src/modules/auth/mfa-operator";
import { hashPassword } from "../src/modules/auth/password";
import { passwordSchema } from "../src/modules/auth/validation";
import { operatorClient } from "./operator-db";

const [command] = process.argv.slice(2);
const option = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
let db: ReturnType<typeof operatorClient> | undefined;
try {
  db = operatorClient();
  const email = option("email")?.trim().toLowerCase();
  if (!email) throw new Error("Укажите --email=<адрес>.");
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  });
  if (!user) throw new Error("Пользователь не найден.");
  if (command === "status") {
    const [row] = await db.$queryRaw<{ enabled: boolean }[]>`
      SELECT synyp_admin.mfa_status(${user.id}) AS "enabled"`;
    console.log(
      `Роль ${user.role}; второй фактор ${row?.enabled ? "настроен" : "не настроен"}.`,
    );
  } else if (command === "enroll-mfa") {
    if (!process.stdout.isTTY)
      throw new Error(
        "Ключ выводится только в интерактивный терминал, не в файл или журнал.",
      );
    if (user.role !== "ADMIN")
      throw new Error("Второй фактор настраивается только для ADMIN.");
    const f = newFactor(user.id);
    await db.$executeRaw`SELECT synyp_admin.enroll_mfa(${user.id}, ${f.secretBytes}, ${f.recoveryHashes}::text[])`;
    console.log(
      [
        "Второй фактор настроен. Прежние подтверждения сессий сброшены.",
        "Добавьте в приложение-аутентификатор (TOTP, SHA-1, 6 цифр, 30 секунд):",
        "  ключ: " + f.secret,
        "  ссылка: " + otpauthUri(email, f.secret),
        "Резервные коды (каждый действует один раз):",
        ...f.recoveryCodes.map((c) => "  " + c),
        "Передайте их администратору лично и очистите экран терминала.",
      ].join("\n"),
    );
  } else if (command === "reset-mfa") {
    await db.$executeRaw`SELECT synyp_admin.reset_mfa(${user.id})`;
    console.log("Второй фактор удалён, сессии требуют повторной настройки.");
  } else if (command === "set-role") {
    const role = option("role");
    if (!role || !["ADMIN", "TEACHER", "PARENT"].includes(role))
      throw new Error("Укажите --role=ADMIN|TEACHER|PARENT.");
    await db.$executeRaw`SELECT synyp_admin.set_role(${user.id}, ${role}::"Role")`;
    console.log(`Роль изменена на ${role}; все сессии пользователя закрыты.`);
  } else if (command === "set-password") {
    // The application role may not change an administrator's credentials.
    if (!process.stdin.isTTY)
      throw new Error("Требуется интерактивный терминал.");
    if (user.role !== "ADMIN")
      throw new Error("Пароли других ролей меняются через сайт.");
    let muted = false;
    const output = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) process.stdout.write(chunk, encoding);
        callback();
      },
    });
    const rl = createInterface({
      input: process.stdin,
      output,
      terminal: true,
    });
    process.stdout.write("Новый пароль (ввод скрыт, минимум 12 символов): ");
    muted = true;
    const password = await rl.question("");
    muted = false;
    rl.close();
    process.stdout.write("\n");
    const hash = await hashPassword(passwordSchema.parse(password));
    await db.$transaction([
      db.account.updateMany({
        where: { userId: user.id, providerId: "credential" },
        data: { password: hash },
      }),
      db.session.deleteMany({ where: { userId: user.id } }),
      db.auditEvent.create({
        data: { targetId: user.id, action: "ADMIN_PASSWORD_SET_BY_OPERATOR" },
      }),
    ]);
    console.log("Пароль администратора изменён, все его сессии закрыты.");
  } else
    throw new Error(
      "Команды: status, enroll-mfa, reset-mfa, set-role, set-password.",
    );
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Операция не выполнена.",
  );
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
}
