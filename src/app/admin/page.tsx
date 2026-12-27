import { headers } from "next/headers";
import Link from "next/link";
import { adminPageUser } from "@/modules/admin/page-user";
import { adminData, adminStatsData } from "@/modules/admin/service";
import { AdminAction, TaxonomyForm } from "@/components/admin/forms";
import {
  dateText,
  momentText,
  levelOrder,
  priceText,
  scheduleText,
  timezoneText,
} from "@/modules/catalog/presentation";
import {
  auditText,
  deletionText,
  formatText,
  policyText,
} from "@/modules/admin/presentation";
import { flagText, stateText } from "@/modules/teaching/presentation";
import { roleLabel } from "@/components/navigation/links";
import { StatusBadge } from "@/components/ui/status-badge";
import { AdminStats } from "@/components/admin/stats";
import { getI18n } from "@/i18n/server";
import { msg } from "@/i18n/core";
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
  const { t, lp, locale } = await getI18n();
  // Справочные названия (предмет, уровень, экзамен, город, язык) — на языке страницы.
  const tr = (text?: string | null) => (text ? t(text) : text);
  // Пустые части (нет экзамена, города, адреса) не оставляют лишних разделителей.
  const line = (...parts: (string | null | undefined)[]) =>
    parts.filter(Boolean).join(" · ");
  const flags = (list: string[]) =>
    list.map((f) => (flagText[f] ? t(flagText[f]) : f)).join(", ");
  const data =
    section === "stats"
      ? await adminStatsData(await headers())
      : await adminData(await headers(), section, page, search);
  return (
    <main id="main">
      <h1 className="mb-6 text-3xl font-bold">{t("Администрирование")}</h1>
      {data.kind === "groups" && (
        <>
          <h2 className="text-2xl">{t("Группы на модерации")}</h2>
          {!data.items.length && <p className="my-6">{t("Очередь пуста.")}</p>}
          {data.items.map((g) =>
            g.revisions.map((r) => (
              <article
                key={r.id}
                className="my-6 rounded-2xl bg-card shadow-soft p-5"
              >
                <h3 className="text-xl font-bold">{r.title}</h3>
                <p>
                  {t("Преподаватель: {name} · группа {status}", {
                    name: g.teacher.name,
                    status: t(stateText[g.status] ?? g.status).toLowerCase(),
                  })}
                </p>
                <p className="whitespace-pre-wrap my-4">{r.description}</p>
                <p>
                  {line(
                    t(r.subject.name),
                    r.level ? t(r.level.name) : t("Любой уровень"),
                    tr(r.exam?.name),
                    tr(r.examComponent?.component.name),
                    tr(r.examComponent?.specification),
                    t(formatText[r.format]),
                    tr(r.city?.name),
                    r.venue,
                    t(r.teachingLanguage),
                  )}
                </p>
                <p>
                  {r.trialLesson
                    ? t(
                        "{price} / месяц · первое занятие бесплатно · вместимость {capacity} · внешние места {external}",
                        {
                          price: priceText(r.monthlyPriceTiyn),
                          capacity: r.proposedCapacity ?? g.capacity,
                          external: g.externallyOccupiedSeats,
                        },
                      )
                    : t(
                        "{price} / месяц · вместимость {capacity} · внешние места {external}",
                        {
                          price: priceText(r.monthlyPriceTiyn),
                          capacity: r.proposedCapacity ?? g.capacity,
                          external: g.externallyOccupiedSeats,
                        },
                      )}
                </p>
                <p>
                  {scheduleText(r.schedule, locale)} ·{" "}
                  {timezoneText(r.timezone, locale)} ·{" "}
                  {t("начало {date}", {
                    date: dateText(r.startDate, locale),
                  })}
                </p>
                <p className="my-3 font-semibold">
                  {t("Контактные признаки: {flags}", {
                    flags:
                      flags(r.contactFlags) ||
                      t("не найдены; ручная проверка обязательна"),
                  })}
                </p>
                {g.publishedRevision && (
                  <section className="my-5 rounded-xl bg-muted p-4">
                    <h4 className="font-semibold">
                      {t("Изменения опубликованной группы")}
                    </h4>
                    <dl className="mt-3 space-y-3 text-sm">
                      {(
                        [
                          [msg("Название"), g.publishedRevision.title, r.title],
                          [
                            msg("Описание"),
                            g.publishedRevision.description,
                            r.description,
                          ],
                          [
                            msg("Предмет"),
                            t(g.publishedRevision.subject.name),
                            t(r.subject.name),
                          ],
                          [
                            msg("Уровень"),
                            tr(g.publishedRevision.level?.name) || t("Любой"),
                            tr(r.level?.name) || t("Любой"),
                          ],
                          [
                            msg("Экзамен"),
                            tr(g.publishedRevision.exam?.name) ||
                              t("Не указан"),
                            tr(r.exam?.name) || t("Не указан"),
                          ],
                          [
                            msg("Цена в месяц"),
                            priceText(g.publishedRevision.monthlyPriceTiyn),
                            priceText(r.monthlyPriceTiyn),
                          ],
                          [
                            msg("Раздел экзамена"),
                            tr(
                              g.publishedRevision.examComponent?.component.name,
                            ) || t("Весь экзамен"),
                            tr(r.examComponent?.component.name) ||
                              t("Весь экзамен"),
                          ],
                          [
                            msg("Пробное занятие"),
                            g.publishedRevision.trialLesson
                              ? t("Бесплатно")
                              : t("Нет"),
                            r.trialLesson ? t("Бесплатно") : t("Нет"),
                          ],
                          [
                            msg("Цена занятия"),
                            g.publishedRevision.lessonPriceTiyn === null
                              ? t("Не указана")
                              : priceText(g.publishedRevision.lessonPriceTiyn),
                            r.lessonPriceTiyn === null
                              ? t("Не указана")
                              : priceText(r.lessonPriceTiyn),
                          ],
                          [
                            msg("Вместимость"),
                            String(g.capacity),
                            String(r.proposedCapacity ?? g.capacity),
                          ],
                          [
                            msg("Расписание"),
                            scheduleText(g.publishedRevision.schedule, locale),
                            scheduleText(r.schedule, locale),
                          ],
                          [
                            msg("Формат"),
                            t(formatText[g.publishedRevision.format]),
                            t(formatText[r.format]),
                          ],
                          [
                            msg("Город"),
                            tr(g.publishedRevision.city?.name) ||
                              t("Не указан"),
                            tr(r.city?.name) || t("Не указан"),
                          ],
                          [
                            msg("Место"),
                            g.publishedRevision.venue || t("Не указано"),
                            r.venue || t("Не указано"),
                          ],
                          [
                            msg("Язык"),
                            t(g.publishedRevision.teachingLanguage),
                            t(r.teachingLanguage),
                          ],
                          [
                            msg("Часовой пояс"),
                            timezoneText(g.publishedRevision.timezone, locale),
                            timezoneText(r.timezone, locale),
                          ],
                          [
                            msg("Начало занятий"),
                            dateText(g.publishedRevision.startDate, locale),
                            dateText(r.startDate, locale),
                          ],
                        ] as [string, string, string][]
                      )
                        .filter(([, before, after]) => before !== after)
                        .map(([label, before, after]) => (
                          <div
                            key={label}
                            className="break-words border-t pt-3"
                          >
                            <dt className="font-semibold">{t(label)}</dt>
                            <dd className="mt-1 whitespace-pre-wrap">
                              {t("Было: {value}", { value: before })}
                            </dd>
                            <dd className="mt-1 whitespace-pre-wrap">
                              {t("Стало: {value}", { value: after })}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </section>
                )}
                {g.publishedRevision && (
                  <details className="my-4">
                    <summary>
                      {t("Действующая опубликованная редакция")}
                    </summary>
                    <p>{g.publishedRevision.title}</p>
                    <p className="whitespace-pre-wrap">
                      {g.publishedRevision.description}
                    </p>
                    <p>
                      {priceText(g.publishedRevision.monthlyPriceTiyn)} ·{" "}
                      {scheduleText(g.publishedRevision.schedule, locale)} ·{" "}
                      {t("вместимость {capacity}", { capacity: g.capacity })}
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
                          ? t("Одобрить группу")
                          : t("Отклонить группу")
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
          <h2 className="text-2xl">{t("Профили на модерации")}</h2>
          {!data.items.length && <p className="my-6">{t("Очередь пуста.")}</p>}
          {data.items.map((p) =>
            p.revisions.map((r) => (
              <article
                key={r.id}
                className="my-6 rounded-2xl bg-card shadow-soft p-5"
              >
                <h3 className="text-xl font-bold">{r.displayName}</h3>
                <p className="whitespace-pre-wrap my-4">{r.biography}</p>
                <p>
                  {t("Контактные признаки: {flags}", {
                    flags: flags(r.contactFlags) || t("не найдены"),
                  })}
                </p>
                {p.publishedRevision && (
                  <details>
                    <summary>{t("Действующая биография")}</summary>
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
                          ? t("Одобрить профиль")
                          : t("Отклонить профиль")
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
          <h2 className="text-2xl">{t("Пользователи")}</h2>
          <form action={lp("/admin")} className="my-5 flex flex-wrap gap-3">
            <input type="hidden" name="section" value="users" />
            <input
              aria-label={t("Поиск пользователей")}
              name="search"
              defaultValue={search}
              maxLength={100}
              placeholder={t("Имя, email или ID")}
              className="min-w-0 flex-1 rounded-xl border p-3"
            />
            <button className="rounded-full bg-primary px-5 py-3 font-bold text-primary-foreground hover:bg-primary-hover">
              {t("Найти")}
            </button>
          </form>
          {!data.items.length && <p>{t("Ничего не найдено.")}</p>}
          {data.items.map((u) => (
            <article
              key={u.id}
              className="my-5 rounded-xl border p-5 break-words"
            >
              <h3>
                {u.name} · {t(roleLabel[u.role])}
              </h3>
              <p>
                {u.guest
                  ? t("Заявка без регистрации · телефон {phone}", {
                      phone: u.phone ?? t("удалён"),
                    })
                  : u.email}
              </p>
              <p>
                {u.guest
                  ? t("Гость: входа нет")
                  : u.emailVerified
                    ? t("Email подтверждён")
                    : t("Email не подтверждён")}{" "}
                ·{" "}
                <StatusBadge tone={u.suspended ? "danger" : "success"}>
                  {u.suspended ? t("Заблокирован") : t("Активен")}
                </StatusBadge>
              </p>
              {u.role !== "ADMIN" && (
                <AdminAction
                  label={u.suspended ? t("Разблокировать") : t("Заблокировать")}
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
          <h2 className="text-2xl">{t("Запросы удаления")}</h2>
          <p className="my-4">
            {t(
              "Удалить данные нужно в течение 30 дней после запроса. Примите запрос в обработку, затем выполните удаление в инструменте оператора: {command}. Финансовые записи и аудит сохраняются.",
              { command: "npm run users:erase" },
            )}
          </p>
          <ul>
            {data.policies.map((p) => (
              <li key={p.key}>
                {p.days === null
                  ? `${t(policyText[p.key] ?? p.key)}: ${t("срок не задан")}`
                  : t("{policy}: срок {days} дн.", {
                      policy: t(policyText[p.key] ?? p.key),
                      days: p.days,
                    })}
                ,{" "}
                {p.legalReviewRequired
                  ? t("требуется правовая проверка")
                  : t("правовая проверка отмечена")}
              </li>
            ))}
          </ul>
          {!data.items.length && (
            <p className="my-6">{t("Запросов на удаление нет.")}</p>
          )}
          {data.items.map((r) => (
            <article key={r.id} className="my-5 rounded-xl border p-5">
              <h3 className="break-words">{r.user.email}</h3>
              <p>
                {t(deletionText[r.status])} · {momentText(r.createdAt, locale)}
              </p>
              {["PENDING", "PROCESSING"].includes(r.status) && (
                <p>
                  {t("Удалить до {date}", {
                    date: momentText(r.deadline, locale),
                  })}{" "}
                  {r.overdue && (
                    <StatusBadge tone="danger">{t("Просрочено")}</StatusBadge>
                  )}
                </p>
              )}
              {r.status !== "COMPLETED" &&
                (r.status === "REJECTED"
                  ? ["PENDING"]
                  : ["PROCESSING", "REJECTED"]
                ).map((status) => (
                  <AdminAction
                    key={status}
                    label={
                      status === "PROCESSING"
                        ? t("Принять в обработку")
                        : status === "REJECTED"
                          ? t("Отклонить запрос")
                          : t("Вернуть на рассмотрение")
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
          <h2 className="text-2xl">{t("Журнал аудита")}</h2>
          <p>
            {t(
              "Идентификаторы и категории действий, без содержимого контактов и секретов.",
            )}
          </p>
          {!data.items.length && (
            <p className="my-6">{t("Записей пока нет.")}</p>
          )}
          {data.items.map((a) => (
            <article
              key={a.id}
              className="my-3 rounded-xl border p-4 text-sm break-all"
            >
              <p className="font-bold">{tr(auditText(a.action)) ?? a.action}</p>
              <p>
                <time dateTime={a.createdAt.toISOString()}>
                  {a.createdAt.toLocaleString(
                    locale === "kk" ? "kk-KZ" : "ru-RU",
                    { timeZone: "Asia/Almaty" },
                  )}
                </time>{" "}
                · <code>{a.action}</code>
              </p>
              <p>
                {t("Администратор/участник: {id}", {
                  id: a.actorId || t("система"),
                })}
              </p>
              <p>{t("Объект: {id}", { id: a.targetId || t("настройка") })}</p>
            </article>
          ))}
        </>
      )}
      {data.kind === "taxonomy" && (
        <>
          <h2 className="text-2xl">{t("Справочники")}</h2>
          <section
            aria-label={t("Предложенные уровни")}
            className="my-5 space-y-3"
          >
            <h3 className="text-xl">{t("Предложенные уровни")}</h3>
            {!data.suggestions.length && <p>{t("Новых предложений нет.")}</p>}
            {data.suggestions.map((s) => (
              <article key={s.id} className="rounded-xl border p-4">
                <h4>{s.name}</h4>
                <AdminAction
                  reasonRequired={false}
                  label={t("Одобрить уровень")}
                  body={{
                    action: "level-suggestion",
                    id: s.id,
                    decision: "approve",
                  }}
                />
                <AdminAction
                  reasonRequired={false}
                  label={t("Отклонить уровень")}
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
            {t(
              "Начальное заполнение добавляет только отсутствующие значения, не меняет существующие. Объявления и пользователи не создаются. Используемые записи удалить нельзя; slug после создания сохраняется.",
            )}
          </p>
          <AdminAction
            reasonRequired={false}
            label={t("Заполнить базовые справочники")}
            body={{ action: "seed-taxonomies", confirm: true }}
          />
          {(
            [
              ["Category", msg("Категории"), data.categories],
              ["Subject", msg("Предметы"), data.subjects],
              ["City", msg("Города"), data.cities],
              ["EducationLevel", msg("Уровни"), levelOrder(data.levels)],
              ["ExamType", msg("Экзамены"), data.exams],
            ] as const
          ).map(([kind, label, items]) => (
            <section key={kind} className="my-8">
              <h3 className="text-xl">{t(label)}</h3>
              <details className="my-4">
                <summary>{t("Добавить: {label}", { label: t(label) })}</summary>
                <TaxonomyForm kind={kind} categories={data.categories} />
              </details>
              {/* Названия справочников показываются как в базе: их здесь редактируют. */}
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
                    label={t("Удалить неиспользуемую запись")}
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
              href={lp(
                `/admin?section=${section}&search=${encodeURIComponent(search)}&page=${page - 1}`,
              )}
            >
              {t("Назад")}
            </Link>
          )}
          <span>{t("Страница {page}", { page })}</span>
          {data.items.length === 20 && (
            <Link
              href={lp(
                `/admin?section=${section}&search=${encodeURIComponent(search)}&page=${page + 1}`,
              )}
            >
              {t("Далее")}
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
