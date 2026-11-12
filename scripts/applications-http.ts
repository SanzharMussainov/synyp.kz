import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/modules/auth/password";
export async function checkApplicationsHttp(base: string) {
  if (
    process.env.RUN_DB_TESTS !== "1" ||
    !process.env.DATABASE_URL?.endsWith("/synyp_test")
  )
    throw new Error("Только тестовая БД.");
  const password = "Synthetic-http-teaching-only-2026";
  const email = "http-application-parent@example.test";
  const user = await db.user.create({
    data: {
      name: "Synthetic parent",
      email,
      emailVerified: true,
      role: "PARENT",
      phone: "+77000000002",
    },
  });
  await db.account.create({
    data: {
      userId: user.id,
      accountId: user.id,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  async function login(email: string) {
    const res = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  }
  const parent = await login(email),
    teacher = await login("catalog-fixture@example.test"),
    outsider = await login("http-role-parent@example.test");
  async function page(path: string, cookie: string, status = 200) {
    const r = await fetch(base + path, {
      redirect: "manual",
      headers: { Cookie: cookie, "User-Agent": "Googlebot" },
    });
    assert.equal(r.status, status, path);
    const html = await r.text();
    if (status === 200) {
      assert.match(html, /noindex/);
      assert.match(r.headers.get("cache-control") || "", /no-store/);
    }
    return html;
  }
  const post = (body: unknown, cookie: string) =>
    fetch(base + "/api/applications", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: base,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  await page("/parent", parent);
  assert.match(
    await page("/parent/apply/demo-lesson-2", parent),
    /Отправить заявку/,
  );
  await page("/parent/apply/demo-lesson-2", "", 307);
  await page("/parent/apply/demo-lesson-2", teacher, 403);
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  const body = {
    action: "apply",
    groupId: g.id,
    revisionId: g.publishedRevisionId,
    requestId: randomUUID(),
    educationLevelId: "",
    contactConsent: true,
  };
  const res = await post(body, parent);
  assert.equal(res.status, 200);
  const { id } = await res.json();
  assert.equal((await (await post(body, parent)).json()).id, id);
  const parentPath = `/parent/applications/${id}`,
    teacherPath = `/teacher/applications/${id}`;
  assert(
    !(await page(parentPath, parent)).includes("catalog-fixture@example.test"),
  );
  assert(!(await page(teacherPath, teacher)).includes(email));
  await page(parentPath, outsider, 404);
  await page(teacherPath, parent, 403);
  await page(parentPath, "", 307);
  assert.equal(
    (await post({ action: "approve", id, version: 0 }, parent)).status,
    403,
  );
  assert.equal(
    (await post({ action: "approve", id, version: 0 }, teacher)).status,
    200,
  );
  assert(
    (await page(parentPath, parent)).includes("catalog-fixture@example.test"),
  );
  assert((await page(teacherPath, teacher)).includes(email));
  const publicHtml = await (await fetch(base + "/groups/demo-lesson-2")).text();
  assert(!publicHtml.includes(email));
  assert(!publicHtml.includes("catalog-fixture@example.test"));
  assert.equal(
    (
      await post(
        {
          action: "request-cancellation",
          id,
          version: 1,
          reason: "SCHEDULE_CHANGED",
        },
        parent,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await post(
        {
          action: "confirm-cancellation",
          id,
          version: 2,
          reason: "NO_LONGER_NEEDED",
        },
        teacher,
      )
    ).status,
    200,
  );
  assert(
    !(await page(parentPath, parent)).includes("catalog-fixture@example.test"),
  );
  assert(!(await page(teacherPath, teacher)).includes(email));
  assert.equal(
    (await post({ action: "approve", id, version: 0 }, teacher)).status,
    200,
  );
  assert.equal(await db.enrollment.count({ where: { applicationId: id } }), 1);
  console.log(
    "PASS: applications HTTP — apply/approve/cancellation, consent, private no-store/noindex, roles/IDOR, idempotency and contacts only during participation.",
  );
}
