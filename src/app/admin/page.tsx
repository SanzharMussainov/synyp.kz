import { headers } from "next/headers";
import Link from "next/link";
import { adminPageUser } from "@/modules/admin/page-user";
import { adminData, adminStatsData } from "@/modules/admin/service";
import { AdminAction, TaxonomyForm } from "@/components/admin/forms";
import { priceText, scheduleText } from "@/modules/catalog/presentation";
import { StatusBadge } from "@/components/ui/status-badge";
import { AdminStats } from "@/components/admin/stats";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await adminPageUser();
  const q = await searchParams;
  const section =
    typeof q.section === "string" &&
    [
      "groups",
      "profiles",
      "users",
      "deletions",
      "audit",
      "taxonomy",
      "stats",
    ].includes(q.section)
      ? q.section
      : "groups";
  const page = Math.floor(Math.min(10000, Math.max(1, Number(q.page) || 1)));
  const search = typeof q.search === "string" ? q.search.slice(0, 100) : "";
  const data =
    section === "stats"
      ? await adminStatsData(await headers())
      : await adminData(await headers(), section, page, search);
  return (
    <main id="main">
      <h1 className="mb-6 text-3xl font-bold">Администрирование</h1>
      {data.kind === "groups" && (
        <>
          <h2 className="text-2xl">Группы на модерации</h2>
          {!data.items.length && <p className="my-6">Очередь пуста.</p>}
          {data.items.map((g) =>
            g.revisions.map((r) => (
              <article
                key={r.id}
                className="my-6 rounded-2xl bg-card shadow-soft p-5"
              >
                <h3 className="text-xl font-bold">{r.title}</h3>
                <p>
                  Преподаватель: {g.teacher.name} · группа {g.status}
                </p>
                <p className="whitespace-pre-wrap my-4">{r.description}</p>
                <p>
                  {r.subject.name} · {r.level?.name || "Любой уровень"} ·{" "}
                  {r.exam?.name} · {r.examComponent?.component.name} ·{" "}
                  {r.examComponent?.specification} · {r.format} · {r.city?.name}{" "}
                  · {r.venue} · {r.teachingLanguage}
                </p>
                <p>
                  {priceText(r.monthlyPriceTiyn)} / месяц
                  {r.trialLesson ? " · первое занятие бесплатно" : ""} ·
                  вместимость {r.proposedCapacity ?? g.capacity} · внешние места{" "}
                  {g.externallyOccupiedSeats}
                </p>
                <p>
                  {scheduleText(r.schedule)} · {r.timezone} · начало{" "}
                  {r.startDate.toISOString().slice(0, 10)}
                </p>
                <p className="my-3 font-semibold">
                  Контактные признаки:{" "}
                  {r.contactFlags.join(", ") ||
                    "не найдены; ручная проверка обязательна"}
                </p>
                {g.publishedRevision && (
                  <section className="my-5 rounded-xl bg-muted p-4">
                    <h4 className="font-semibold">
                      Изменения опубликованной группы
                    </h4>
                    <dl className="mt-3 space-y-3 text-sm">
                      {[
                        ["Название", g.publishedRevision.title, r.title],
                        [
                          "Описание",
                          g.publishedRevision.description,
                          r.description,
                        ],
                        [
                          "Предмет",
                          g.publishedRevision.subject.name,
                          r.subject.name,
                        ],
                        [
                          "Уровень",
                          g.publishedRevision.level?.name || "Любой",
                          r.level?.name || "Любой",
                        ],
                        [
                          "Экзамен",
                          g.publishedRevision.exam?.name || "Не указан",
                          r.exam?.name || "Не указан",
                        ],
                        [
                          "Цена в месяц",
                          priceText(g.publishedRevision.monthlyPriceTiyn),
                          priceText(r.monthlyPriceTiyn),
                        ],
                        [
                          "Раздел экзамена",
                          g.publishedRevision.examComponent?.component.name ||
                            "Весь экзамен",
                          r.examComponent?.component.name || "Весь экзамен",
                        ],
                        [
                          "Пробное занятие",
                          g.publishedRevision.trialLesson ? "Бесплатно" : "Нет",
                          r.trialLesson ? "Бесплатно" : "Нет",
                        ],
                        [
                          "Цена занятия",
                          g.publishedRevision.lessonPriceTiyn === null
                            ? "Не указана"
                            : priceText(g.publishedRevision.lessonPriceTiyn),
                          r.lessonPriceTiyn === null
                            ? "Не указана"
                            : priceText(r.lessonPriceTiyn),
                        ],
                        [
                          "Вместимость",
                          String(g.capacity),
                          String(r.proposedCapacity ?? g.capacity),
                        ],
                        [
                          "Расписание",
                          scheduleText(g.publishedRevision.schedule),
                          scheduleText(r.schedule),
                        ],
                        ["Формат", g.publishedRevision.format, r.format],
                        [
                          "Город",
                          g.publishedRevision.city?.name || "Не указан",
                          r.city?.name || "Не указан",
                        ],
                        [
                          "Место",
                          g.publishedRevision.venue || "Не указано",
                          r.venue || "Не указано",
                        ],
                        [
                          "Язык",
                          g.publishedRevision.teachingLanguage,
                          r.teachingLanguage,
                        ],
                        [
                          "Часовой пояс",
                          g.publishedRevision.timezone,
                          r.timezone,
                        ],
                        [
                          "Начало занятий",
                          g.publishedRevision.startDate
                            .toISOString()
                            .slice(0, 10),
                          r.startDate.toISOString().slice(0, 10),
                        ],
                      ]
                        .filter(([, before, after]) => before !== after)
                        .map(([label, before, after]) => (
                          <div
                            key={label}
                            className="break-words border-t pt-3"
                          >
                            <dt className="font-semibold">{label}</dt>
                            <dd className="mt-1 whitespace-pre-wrap">
                              Было: {before}
                            </dd>
                            <dd className="mt-1 whitespace-pre-wrap">
                              Стало: {after}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </section>
                )}
                {g.publishedRevision && (
                  <details className="my-4">
                    <summary>Действующая опубликованная редакция</summary>
                    <p>{g.publishedRevision.title}</p>
                    <p className="whitespace-pre-wrap">
                      {g.publishedRevision.description}
                    </p>
                    <p>
                      {priceText(g.publishedRevision.monthlyPriceTiyn)} ·{" "}
                      {scheduleText(g.publishedRevision.schedule)} · вместимость{" "}
                      {g.capacity}
                    </p>
                  </details>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  {(["approve", "reject"] as const).map((decision) => (
                    <AdminAction
                      key={decision}
                      review
                      label={
                        decision === "approve"
                          ? "Одобрить группу"
                          : "Отклонить группу"
                      }
                      body={{
                        action: "review",
                        kind: "group",
                        id: g.id,
                        version: g.version,
                        revisionId: r.id,
                        decision,
                      }}
                    />
                  ))}
                </div>
              </article>
            )),
          )}
        </>
      )}
      {data.kind === "profiles" && (
        <>
          <h2 className="text-2xl">Профили на модерации</h2>
          {!data.items.length && <p className="my-6">Очередь пуста.</p>}
          {data.items.map((p) =>
            p.revisions.map((r) => (
              <article
                key={r.id}
                className="my-6 rounded-2xl bg-card shadow-soft p-5"
              >
                <h3 className="text-xl font-bold">{r.displayName}</h3>
                <p className="whitespace-pre-wrap my-4">{r.biography}</p>
                <p>
                  Контактные признаки:{" "}
                  {r.contactFlags.join(", ") || "не найдены"}
                </p>
                {p.publishedRevision && (
                  <details>
                    <summary>Действующая биография</summary>
                    <p>{p.publishedRevision.displayName}</p>
                    <p>{p.publishedRevision.biography}</p>
                  </details>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  {(["approve", "reject"] as const).map((decision) => (
                    <AdminAction
                      key={decision}
                      review
                      label={
                        decision === "approve"
                          ? "Одобрить профиль"
                          : "Отклонить профиль"
                      }
                      body={{
                        action: "review",
                        kind: "profile",
                        id: p.userId,
                        version: p.version,
                        revisionId: r.id,
                        decision,
                      }}
                    />
                  ))}
                </div>
              </article>
            )),
          )}
        </>
      )}
      {data.kind === "users" && (
        <>
          <h2 className="text-2xl">Пользователи</h2>
          <form className="my-5 flex flex-wrap gap-3">
            <input type="hidden" name="section" value="users" />
            <input
              aria-label="Поиск пользователей"
              name="search"
              defaultValue={search}
              maxLength={100}
              placeholder="Имя, email или ID"
              className="min-w-0 flex-1 rounded-xl border p-3"
            />
            <button className="rounded-full bg-primary px-5 py-3 font-bold text-primary-foreground hover:bg-primary-hover">
              Найти
            </button>
          </form>
          {!data.items.length && <p>Ничего не найдено.</p>}
          {data.items.map((u) => (
            <article
              key={u.id}
              className="my-5 rounded-xl border p-5 break-words"
            >
              <h3>
                {u.name} · {u.role}
              </h3>
              <p>
                {u.guest
                  ? `Заявка без регистрации · телефон ${u.phone ?? "удалён"}`
                  : u.email}
              </p>
              <p>
                {u.guest
                  ? "Гость: входа нет"
                  : `Email ${u.emailVerified ? "подтверждён" : "не подтверждён"}`}{" "}
                ·{" "}
                <StatusBadge tone={u.suspended ? "danger" : "success"}>
                  {u.suspended ? "Заблокирован" : "Активен"}
                </StatusBadge>
              </p>
              {u.role !== "ADMIN" && (
                <AdminAction
                  label={u.suspended ? "Разблокировать" : "Заблокировать"}
                  body={{
                    action: "user-status",
                    id: u.id,
                    expectedUpdatedAt: u.updatedAt.toISOString(),
                    suspended: !u.suspended,
                  }}
                />
              )}
            </article>
          ))}
        </>
      )}
      {data.kind === "deletions" && (
        <>
          <h2 className="text-2xl">Запросы удаления</h2>
          <p className="my-4">
            Фактическое удаление и анонимизация заблокированы до согласования
            оснований и сроков хранения. Принятие в обработку не означает
            удаления. История участия и аудит сохраняются.
          </p>
          <ul>
            {data.policies.map((p) => (
              <li key={p.key}>
                {p.key}: {p.days ?? "срок не задан"},{" "}
                {p.legalReviewRequired
                  ? "требуется правовая проверка"
                  : "правовая проверка отмечена"}
              </li>
            ))}
          </ul>
          {data.items.map((r) => (
            <article key={r.id} className="my-5 rounded-xl border p-5">
              <h3 className="break-words">{r.user.email}</h3>
              <p>
                {r.status} · {r.createdAt.toISOString().slice(0, 10)}
              </p>
              {r.status !== "COMPLETED" &&
                (r.status === "REJECTED"
                  ? ["PENDING"]
                  : ["PROCESSING", "REJECTED"]
                ).map((status) => (
                  <AdminAction
                    key={status}
                    label={
                      status === "PROCESSING"
                        ? "Принять в обработку"
                        : status === "REJECTED"
                          ? "Отклонить запрос"
                          : "Вернуть на рассмотрение"
                    }
                    body={{
                      action: "deletion",
                      id: r.id,
                      expectedUpdatedAt: r.updatedAt.toISOString(),
                      status,
                    }}
                  />
                ))}
            </article>
          ))}
        </>
      )}
      {data.kind === "stats" && <AdminStats data={data} />}
      {data.kind === "audit" && (
        <>
          <h2 className="text-2xl">Журнал аудита</h2>
          <p>
            Идентификаторы и категории действий, без содержимого контактов и
            секретов.
          </p>
          {data.items.map((a) => (
            <article
              key={a.id}
              className="my-3 rounded-xl border p-4 text-sm break-all"
            >
              <p>
                {a.createdAt.toISOString()} · {a.action}
              </p>
              <p>Администратор/участник: {a.actorId || "система"}</p>
              <p>Объект: {a.targetId || "настройка"}</p>
            </article>
          ))}
        </>
      )}
      {data.kind === "taxonomy" && (
        <>
          <h2 className="text-2xl">Справочники</h2>
          <section aria-label="Предложенные уровни" className="my-5 space-y-3">
            <h3 className="text-xl">Предложенные уровни</h3>
            {!data.suggestions.length && <p>Новых предложений нет.</p>}
            {data.suggestions.map((s) => (
              <article key={s.id} className="rounded-xl border p-4">
                <h4>{s.name}</h4>
                <AdminAction
                  reasonRequired={false}
                  label="Одобрить уровень"
                  body={{
                    action: "level-suggestion",
                    id: s.id,
                    decision: "approve",
                  }}
                />
                <AdminAction
                  reasonRequired={false}
                  label="Отклонить уровень"
                  body={{
                    action: "level-suggestion",
                    id: s.id,
                    decision: "reject",
                  }}
                />
              </article>
            ))}
          </section>
          <p className="my-4">
            Начальное заполнение добавляет только отсутствующие значения, не
            меняет существующие. Объявления и пользователи не создаются.
            Используемые записи удалить нельзя; slug после создания сохраняется.
          </p>
          <AdminAction
            reasonRequired={false}
            label="Заполнить базовые справочники"
            body={{ action: "seed-taxonomies", confirm: true }}
          />
          {(
            [
              ["Category", "Категории", data.categories],
              ["Subject", "Предметы", data.subjects],
              ["City", "Города", data.cities],
              ["EducationLevel", "Уровни", data.levels],
              ["ExamType", "Экзамены", data.exams],
            ] as const
          ).map(([kind, label, items]) => (
            <section key={kind} className="my-8">
              <h3 className="text-xl">{label}</h3>
              <details className="my-4">
                <summary>Добавить: {label}</summary>
                <TaxonomyForm kind={kind} categories={data.categories} />
              </details>
              {items.map((item) => (
                <details key={item.id} className="my-2 rounded-xl border p-3">
                  <summary>{item.name}</summary>
                  <TaxonomyForm
                    kind={kind}
                    item={item}
                    categories={data.categories}
                  />
                  <AdminAction
                    reasonRequired={false}
                    label="Удалить неиспользуемую запись"
                    body={{
                      action: "taxonomy-delete",
                      kind,
                      id: item.id,
                      expectedName: item.name,
                      expectedDescription:
                        "description" in item ? item.description : "",
                      expectedCategoryId:
                        "categoryId" in item ? item.categoryId : "",
                    }}
                  />
                </details>
              ))}
            </section>
          ))}
        </>
      )}
      {data.kind !== "taxonomy" && data.kind !== "stats" && (
        <nav className="mt-8 flex gap-5">
          {page > 1 && (
            <Link
              href={`/admin?section=${section}&search=${encodeURIComponent(search)}&page=${page - 1}`}
            >
              Назад
            </Link>
          )}
          <span>Страница {page}</span>
          {data.items.length === 20 && (
            <Link
              href={`/admin?section=${section}&search=${encodeURIComponent(search)}&page=${page + 1}`}
            >
              Далее
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
