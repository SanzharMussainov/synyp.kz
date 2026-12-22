// Operator command: erase the personal data of an account or of a guest application.
//   npm run users:erase                        — open requests, deadlines, obstacles
//   npm run users:erase -- account --request=<id>
//   npm run users:erase -- guest               — asks for the phone (not an argument:
//                                                it must not stay in the shell history)
// Irreversible, therefore: an interactive terminal, a request accepted in the admin panel
// (for accounts), the word DELETE typed by the operator, and --confirm-database=<name>
// for anything but synyp_test. Needs the migrator credentials, like admin-operator.ts;
// SYNYP_AVATAR_ROOT is needed only for a teacher with a photo.
import { createInterface } from "node:readline/promises";
import {
  EraseRefused,
  eraseAccount,
  eraseGuest,
  findGuest,
  listEraseRequests,
} from "../src/admin-tools/erase-personal-data";
import { normalizePhone } from "../src/modules/auth/phone";
import { avatarStore } from "../src/modules/teacher-profiles/avatar-store";
import { operatorClient } from "./operator-db";

const command = process.argv[2]?.startsWith("--") ? undefined : process.argv[2];
const requestId = process.argv
  .find((a) => a.startsWith("--request="))
  ?.slice("--request=".length);
const day = (d: Date) => d.toISOString().slice(0, 10);

async function ask(question: string) {
  if (!process.stdin.isTTY)
    throw new Error("Требуется интерактивный терминал.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}
async function confirm() {
  if (
    (await ask(
      "Отменить удаление нельзя. Для продолжения введите DELETE: ",
    )) !== "DELETE"
  )
    throw new Error("Удаление отменено, данные не изменены.");
}

let db: ReturnType<typeof operatorClient> | undefined;
try {
  db = operatorClient();
  if (command === undefined) {
    const rows = await listEraseRequests(db);
    if (!rows.length) console.log("Открытых запросов на удаление нет.");
    for (const r of rows)
      console.log(
        [
          `${r.id} · ${r.role} · ${r.email}`,
          `  ${r.status === "PROCESSING" ? "принят в обработку" : "ещё не принят в панели администратора"}; удалить до ${day(r.deadline)}${r.deadline < new Date() ? " — ПРОСРОЧЕН" : ""}`,
          ...r.blockers.map((b) => `  мешает: ${b}`),
        ].join("\n"),
      );
  } else if (command === "account") {
    if (!requestId) throw new Error("Укажите --request=<номер запроса>.");
    const request = (await listEraseRequests(db)).find(
      (r) => r.id === requestId,
    );
    if (!request) throw new Error("Открытый запрос не найден.");
    console.log(`Удаляются данные: ${request.role} · ${request.email}`);
    console.log(
      "Адрес после удаления узнать нельзя: если нужно ответить человеку, запишите его сейчас.",
    );
    await confirm();
    const root = process.env.SYNYP_AVATAR_ROOT;
    const store = root ? avatarStore(root) : undefined;
    const result = await eraseAccount(
      db,
      requestId,
      store &&
        (async (key) => {
          await store.remove("pending", key);
          await store.remove("approved", key);
        }),
    );
    console.log(
      `Данные удалены. Отменено заявок: ${result.cancelledApplications}, участий: ${result.endedLessons}, фотографий: ${result.photos.length - result.photosLeft}.`,
    );
    if (result.photosLeft)
      throw new Error(
        `Не удалось удалить файлы фотографий: ${result.photosLeft}. Повторите: npm run avatars:cleanup -- --apply.`,
      );
  } else if (command === "guest") {
    const phone = normalizePhone(await ask("Телефон из заявки: "));
    if (!phone) throw new Error("Телефон указан неверно.");
    const guest = await findGuest(db, phone);
    if (!guest)
      throw new Error("Заявок без регистрации с таким телефоном нет.");
    for (const a of guest.relationships.flatMap((r) => r.applications))
      console.log(
        `  ${day(a.createdAt)} · ${JSON.stringify(a.guestName ?? "")} · ${JSON.stringify(a.revision.title)} · ${a.status}`,
      );
    await confirm();
    const result = await eraseGuest(db, guest.id);
    console.log(
      `Имя и телефон удалены. Отменено заявок: ${result.cancelledApplications}, участий: ${result.endedLessons}.`,
    );
  } else throw new Error("Команды: без команды (список), account, guest.");
} catch (error) {
  console.error(
    error instanceof EraseRefused
      ? `Удаление не выполнено, данные не изменены:\n${error.reasons.map((r) => "  - " + r).join("\n")}`
      : error instanceof Error
        ? error.message
        : "Операция не выполнена.",
  );
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
}
