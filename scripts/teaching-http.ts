import assert from "node:assert/strict";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/modules/auth/password";
export async function checkTeachingHttp(base: string) {
  if (
    process.env.RUN_DB_TESTS !== "1" ||
    !process.env.DATABASE_URL?.endsWith("/synyp_test")
  )
    throw new Error("Только тестовая БД.");
  const password = "Synthetic-http-teaching-only-2026";
  const hashed = await hashPassword(password);
  async function login(id: string, email: string) {
    await db.account.create({
      data: {
        userId: id,
        accountId: id,
        providerId: "credential",
        password: hashed,
      },
    });
    const response = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 200);
    return response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  }
  const user = await db.user.findUniqueOrThrow({
    where: { email: "catalog-fixture@example.test" },
  });
  const cookie = await login(user.id, user.email);
  const post = (body: unknown, c = cookie) =>
    fetch(base + "/api/teaching", {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json", Cookie: c },
      body: JSON.stringify(body),
    });
  async function page(path: string, c = cookie, status = 200) {
    const res = await fetch(base + path, {
      headers: { Cookie: c, "User-Agent": "Googlebot" },
      redirect: "manual",
    });
    assert.equal(res.status, status, path);
    const html = await res.text();
    if (status === 200) assert.match(html, /noindex/);
    return html;
  }
  assert.match(await page("/teacher"), /Мои группы/);
  assert.match(await page("/teacher/groups/new"), /Сохранить черновик/);
  const data = {
    title: "Синтетическая HTTP группа",
    description:
      "Описание синтетической программы для HTTP-проверки кабинета и серверных прав доступа.",
    subjectId: (
      await db.subject.findUniqueOrThrow({ where: { slug: "demo-math" } })
    ).id,
    levelId: "",
    examId: "",
    format: "ONLINE",
    cityId: "",
    venue: "",
    teachingLanguage: "Русский",
    timezone: "Asia/Almaty",
    startDate: "2027-01-15",
    monthlyPrice: "10000.50",
    capacity: 8,
    schedule: [{ weekday: 1, startMinute: 1000, endMinute: 1060 }],
  };
  const created = await post({ action: "create", data });
  assert.equal(created.status, 200);
  const { id } = await created.json();
  assert.match(
    await page(`/teacher/groups/${id}`),
    /Синтетическая HTTP группа/,
  );
  assert.equal((await post({ action: "submit", id, version: 0 })).status, 200);
  const group = await db.group.findUniqueOrThrow({ where: { id } });
  assert.equal(group.status, "PENDING_REVIEW");
  assert.equal(
    (
      await fetch(base + `/groups/${group.slug}`, {
        headers: { "User-Agent": "Googlebot" },
      })
    ).status,
    404,
  );
  for (const role of ["PARENT", "ADMIN", "TEACHER"] as const) {
    const email = `http-role-${role.toLowerCase()}@example.test`;
    const u = await db.user.create({
      data: {
        name: "Synthetic role",
        email,
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? { teacherProfile: { create: { displayName: "Synthetic other" } } }
          : {}),
      },
    });
    const c = await login(u.id, email);
    if (role !== "TEACHER") {
      await page("/teacher", c, 403);
      await page("/teacher/groups/new", c, 403);
    } else await page(`/teacher/groups/${id}`, c, 404);
    assert.equal(
      (await post({ action: "archive", id, version: 1 }, c)).status,
      role === "TEACHER" ? 404 : 403,
    );
  }
  await page("/teacher/groups/new", "", 307);
  await page(`/teacher/groups/${id}`, "", 307);
  assert.equal(
    (
      await post({
        action: "profile-save",
        version: 0,
        data: { displayName: "Синтетическое имя", biography: data.description },
      })
    ).status,
    200,
  );
  assert.equal(
    (await post({ action: "profile-submit", version: 1 })).status,
    200,
  );
  assert.equal((await post({ action: "archive", id, version: 1 })).status, 200);
  assert.equal(
    (await post({ action: "save", id, version: 2, data })).status,
    409,
  );
  console.log(
    "PASS: teacher HTTP — SSR форм/noindex, create/submit/profile/archive, 401/403/404/409, закрытые черновики и защита владельца.",
  );
}
