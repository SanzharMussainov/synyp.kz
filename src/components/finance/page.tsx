import Link from "next/link";
import { headers } from "next/headers";
import { forbidden, notFound } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import { financeData } from "@/modules/finance/service";
import { DomainError } from "@/modules/auth/errors";
import { money } from "@/modules/finance/calculation";
import { dateText } from "@/modules/catalog/presentation";
import { paymentCode } from "@/modules/finance/payment-code";
import { FinanceForm } from "./form";
import { PaymentSteps } from "./payment-steps";
import { getI18n } from "@/i18n/server";
import { msg } from "@/i18n/core";
import {
  paymentView,
  matchesPaymentFilter,
} from "@/modules/finance/payment-view";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";

// Страница платежей Synyp — общая для преподавателя и администратора, весь текст
// переводится (docs/I18N.md). Команды инструмента администратора
// (npm run finance:admin -- …) остаются как есть: их вводят в терминале.
const filters = [
  ["all", msg("Все ведомости")],
  ["pending", msg("Ожидают оплаты")],
  ["partial", msg("Частично оплачено")],
  ["paid", msg("Оплачено")],
  ["disputed", msg("Спорные")],
  ["history", msg("История платежей")],
] as const;

export async function FinancePage({
  role,
  teacherId,
  filter = "all",
  code,
}: {
  role: "TEACHER" | "ADMIN";
  teacherId?: string;
  filter?: string;
  /** Код, по которому ведомость не нашлась (поиск администратора). */
  code?: string;
}) {
  const user = await pageUser();
  if (user.role !== role) forbidden();
  const { t, lp, locale } = await getI18n();
  // Дата словами: «10 января 2026 г.»; в журнале и расчётах даты остаются YYYY-MM-DD.
  const day = (value: Date | string) => dateText(new Date(value), locale);
  const amount = {
    name: "amountKzt",
    label: t("Сумма, ₸ (до двух знаков после запятой)"),
  };
  const month = {
    name: "serviceMonth",
    label: t("Месяц услуги"),
    type: "month" as const,
  };
  const d = await financeData(await headers(), teacherId).catch((e) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  if (d.kind === "teachers")
    return (
      <main id="main">
        <h1 className="text-3xl font-bold">{t("Финансы преподавателей")}</h1>
        <form action={lp("/admin/finance")} className="my-6 space-y-3">
          <label className="block">
            {t("Код ведомости или назначение платежа из банковской выписки")}
            <input
              name="code"
              required
              maxLength={200}
              defaultValue={code}
              className="mt-2 w-full rounded-xl border p-3"
            />
          </label>
          <Button type="submit">{t("Найти ведомость")}</Button>
          {code && (
            <p role="status">{t("Ведомость с таким кодом не найдена.")}</p>
          )}
        </form>
        <ul className="my-6 space-y-4">
          {d.items.map((item) => (
            <li key={item.id}>
              <Link
                className="text-primary-ink underline"
                href={lp(`/admin/finance?teacher=${item.id}`)}
              >
                {item.name} · {item.id.slice(0, 8)}
              </Link>
            </li>
          ))}
        </ul>
      </main>
    );
  // A requested statement counts as waiting only while it matches the current preview.
  const issueLines = d.preview.filter((l) => l.amountTiyn !== 0n);
  const issueRequested =
    d.pendingIssue !== null &&
    d.pendingIssue.expectedLines === issueLines.length &&
    d.pendingIssue.expectedTotalTiyn ===
      issueLines.reduce((s, l) => s + l.amountTiyn, 0n);
  // The week in force: the first issued week or the latest approved revision.
  const weekInForce = (id: string, weekStart: Date) => {
    const original = weekStart.toISOString().slice(0, 10),
      current = d.weeklyEstimates.get(id)?.start ?? original;
    return current === original
      ? t("Начало недели: {date}", { date: day(original) })
      : t(
          "Начало недели: {current} (после пересмотра; первоначально {original})",
          { current: day(current), original: day(original) },
        );
  };
  const isAdmin = role === "ADMIN",
    pending = d.events.filter((e) => !e.review).length;
  const weekly = d.enrollments.filter(
    (e) =>
      d.terms.find((t) => t.id === e.relationshipId)?.tariff ===
      "ONE_WEEK_LESSON_VALUE",
  );
  const legacy = d.enrollments.filter(
    (e) =>
      d.terms.find((t) => t.id === e.relationshipId)?.tariff ===
      "LEGACY_THREE_MONTH_PERCENT",
  );
  // Акция запуска (миграция 26): связи без комиссии, по одной строке на связь.
  const launch = d.enrollments.filter(
    (e, i, all) =>
      d.terms.find((t) => t.id === e.relationshipId)?.tariff ===
        "LAUNCH_FREE" &&
      all.findIndex((x) => x.relationshipId === e.relationshipId) === i,
  );
  // Сколько ещё перевести: долг без уже заявленных, но не проверенных переводов.
  const toPay = (s: (typeof d.statements)[number]) =>
    s.dueTiyn -
    s.transfers
      .filter((x) => !x.decision)
      .reduce((sum, x) => sum + x.amountTiyn, 0n);
  const parentName = (name?: string | null) => name || t("Родитель");
  const groupTitle = (title?: string | null) => title || t("Группа");
  return (
    <main id="main" className="space-y-8">
      <h1 className="text-3xl font-bold wrap-anywhere">
        {isAdmin ? t("Финансы") : t("Мои платежи Synyp")} · {d.owner.name}
      </h1>
      <p>
        {t(
          "Родитель оплачивает занятия вам напрямую. Здесь вы отмечаете оплаты занятий и видите комиссию Synyp за учеников, найденных через сайт. Комиссии за месяц объединяются в одну ведомость — её можно оплатить одним банковским переводом.",
        )}
      </p>
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-muted p-5">
          {t("К оплате по ведомостям")}
          <p className="text-xl font-bold">
            {money(d.statements.reduce((s, x) => s + x.dueTiyn, 0n))}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-5">
          {t("Доступный кредит")}
          <p className="text-xl font-bold" data-testid="finance-credit">
            {money(d.creditTiyn)}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-5">
          {t("Предварительная разница к следующей ведомости")}
          <p className="text-xl font-bold">
            {money(d.preview.reduce((s, x) => s + x.amountTiyn, 0n))}
          </p>
          <p className="text-xs">
            {legacy.length
              ? t("Включая ещё не проверенные операции.")
              : t(
                  "Только проверенные оплаты: комиссия первой недели попадёт сюда, когда неделя закончится.",
                )}
          </p>
        </div>
      </section>
      {launch.length > 0 && (
        <section
          aria-labelledby="launch-free"
          className="rounded-2xl bg-mint p-5 text-mint-ink"
        >
          <h2 id="launch-free" className="text-xl font-semibold">
            {t("Без комиссии: акция запуска")}
          </h2>
          <p className="mt-2">
            {t(
              "Эти ученики впервые подали заявку во время акции запуска. Комиссии Synyp за них нет — ни сейчас, ни потом. Отмечать их занятия и оплаты не нужно.",
            )}
          </p>
          <ul className="mt-3 list-disc pl-6">
            {launch.map((e) => (
              <li key={e.relationshipId}>
                {parentName(e.relationship.parent.name)} ·{" "}
                {groupTitle(e.application?.revision.title)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 className="text-2xl font-semibold">
          {t("Первая комиссионная неделя")}
        </h2>
        <p>
          {t(
            "Комиссия Synyp — стоимость первой недели фактически проведённых и оплаченных занятий каждого ученика, которого привела платформа. Оплачивается один раз.",
          )}
        </p>
        <p>
          {t(
            "Три занятия по 3 000 ₸ в понедельник, среду и пятницу дают комиссию 9 000 ₸. Со второй недели дополнительных начислений за этого ученика нет.",
          )}
        </p>
        {!isAdmin && weekly.length > 0 && (
          <FinanceForm
            label={t("Записать занятие")}
            repeatable
            body={{ action: "lesson" }}
            fields={[
              {
                name: "enrollmentId",
                label: t("Зачисление"),
                options: weekly.map((e) => ({
                  value: e.id,
                  label:
                    groupTitle(e.application?.revision.title) +
                    " · " +
                    e.id.slice(0, 8),
                })),
              },
              {
                name: "localDate",
                label: t("Дата занятия в часовом поясе группы"),
                type: "date",
              },
              { name: "startTime", label: t("Время начала (ЧЧ:ММ)") },
              {
                name: "priceBasis",
                label: t("Основание цены"),
                options: [
                  { value: "ENROLLMENT_TERMS", label: t("Условия зачисления") },
                  {
                    value: "WRITTEN_AGREEMENT",
                    label: t(
                      "Письменное соглашение с родителем, доступно для проверки",
                    ),
                  },
                ],
              },
              amount,
              {
                name: "status",
                label: t("Состояние занятия"),
                options: [
                  { value: "PAID", label: t("Проведено и оплачено") },
                  { value: "UNPAID", label: t("Проведено, оплата ожидается") },
                  { value: "CANCELLED", label: t("Отменено") },
                ],
              },
            ]}
          />
        )}
        {d.terms
          .filter(
            (t) =>
              t.tariff === "ONE_WEEK_LESSON_VALUE" &&
              // Отклонённая или ещё не одобренная заявка: ученика нет, показывать нечего.
              d.enrollments.some((e) => e.relationshipId === t.id),
          )
          .map((term) => (
            <div key={term.id} className="my-4">
              <strong>
                {parentName(
                  d.enrollments.find((e) => e.relationshipId === term.id)
                    ?.relationship.parent.name,
                )}{" "}
                ·{" "}
                {groupTitle(
                  d.enrollments.find((e) => e.relationshipId === term.id)
                    ?.application?.revision.title,
                )}
              </strong>
              <p className="text-sm">
                {t(
                  "Согласованная цена занятия: {price}. Оплаченные занятия и возвраты показаны ниже; итог первой недели рассчитан сервером.",
                  {
                    price:
                      term.agreedLessonTiyn === null
                        ? t("не указана")
                        : money(term.agreedLessonTiyn),
                  },
                )}
              </p>
              <p>
                {term.weekStart
                  ? weekInForce(term.id, term.weekStart)
                  : d.weeklyEstimates.has(term.id)
                    ? t(
                        "Начало недели предварительно: {date} (закрепляется первой ведомостью)",
                        { date: day(d.weeklyEstimates.get(term.id)!.start) },
                      )
                    : t("Первая оплата ожидает подтверждения")}{" "}
                · {term.agreedTimezone}
              </p>
              {isAdmin &&
                d.anchorReviews
                  .filter((r) => r.relationshipId === term.id)
                  .map((r) => (
                    <div
                      key={r.decisionKey}
                      data-week-revision={r.decisionKey}
                      className="my-3 rounded-xl border border-sun-line p-4"
                    >
                      <p role="alert">
                        <strong>
                          {t(
                            "Пересмотр первой недели №{n}: подтверждено занятие {proposed}, раньше действующего начала {fixed}.",
                            {
                              n: r.sequence,
                              proposed: day(r.proposedStart),
                              fixed: day(r.fixedStart),
                            },
                          )}
                        </strong>
                      </p>
                      <p>
                        {t(
                          "Действующий период: {from} — {to}, комиссия {amount}.",
                          {
                            from: day(r.fixedStart),
                            to: day(r.fixedEnd),
                            amount: money(r.currentTiyn),
                          },
                        )}
                      </p>
                      <p>
                        {t(
                          "Предлагаемый период: {from} — {to}, комиссия {amount}.",
                          {
                            from: day(r.proposedStart),
                            to: day(r.proposedEnd),
                            amount: money(r.proposedTiyn),
                          },
                        )}
                      </p>
                      <p data-testid="week-revision-difference">
                        {t(
                          "Изменение стоимости недели {difference} · уже выставлено по связи {billed}",
                          {
                            difference: money(r.differenceTiyn),
                            billed: money(r.billedTiyn),
                          },
                        )}
                      </p>
                      <p data-testid="week-revision-next-line">
                        {t(
                          "Строка следующей ведомости при одобрении — {amount}",
                          { amount: money(r.nextLineTiyn) },
                        )}
                      </p>
                      <ul className="my-2 list-disc pl-6 text-sm">
                        {r.lessons.map((l) => (
                          <li key={l.lessonId}>
                            {day(l.localDate)} · {money(l.netTiyn)} ·{" "}
                            {l.previous && l.proposed
                              ? t("в обоих периодах")
                              : l.proposed
                                ? t("входит в новый период")
                                : l.previous
                                  ? t("выходит из периода")
                                  : t("вне обоих периодов")}
                          </li>
                        ))}
                      </ul>
                      <p className="text-sm">
                        {t(
                          "Выпущенные ведомости не изменяются. После одобрения разница войдёт в следующую ведомость.",
                        )}
                      </p>
                      {d.pendingRevisions.get(r.relationshipId)?.decisionKey ===
                      r.decisionKey ? (
                        <p data-testid="week-revision-pending">
                          {d.pendingRevisions.get(r.relationshipId)!
                            .decision === "APPROVED"
                            ? t(
                                "Одобрение запрошено, ожидает подтверждения администратора с кодом TOTP",
                              )
                            : t(
                                "Отклонение запрошено, ожидает подтверждения администратора с кодом TOTP",
                              )}
                          {/* Команда инструмента администратора не переводится. */}
                          : npm run finance:admin -- revisions
                        </p>
                      ) : r.pendingDeclarations > 0 ? (
                        <p>
                          {t("Сначала проверьте декларации этой связи ({n}).", {
                            n: r.pendingDeclarations,
                          })}
                        </p>
                      ) : (
                        <div className="grid gap-3 md:grid-cols-2">
                          <FinanceForm
                            label={t("Одобрить пересмотр недели")}
                            body={{
                              action: "week-revision",
                              relationshipId: r.relationshipId,
                              decisionKey: r.decisionKey,
                              billedBeforeTiyn: r.billedTiyn.toString(),
                              decision: "APPROVED",
                              reason: "LATE_DECLARATION_VERIFIED",
                            }}
                          />
                          <FinanceForm
                            label={t("Отклонить пересмотр недели")}
                            body={{
                              action: "week-revision",
                              relationshipId: r.relationshipId,
                              decisionKey: r.decisionKey,
                              billedBeforeTiyn: r.billedTiyn.toString(),
                              decision: "REJECTED",
                            }}
                            fields={[
                              {
                                name: "reason",
                                label: t("Основание отказа"),
                                options: [
                                  {
                                    value: "NOT_CONFIRMED",
                                    label: t("Занятие не подтверждено"),
                                  },
                                  {
                                    value: "DECLARATION_ERROR",
                                    label: t("Ошибка декларации"),
                                  },
                                ],
                              },
                            ]}
                          />
                        </div>
                      )}
                    </div>
                  ))}
              {d.weekRevisions
                .filter((r) => r.relationshipId === term.id)
                .map((r) => {
                  const vars = {
                    n: r.sequence,
                    from: day(r.previousStart),
                    to: day(r.proposedStart),
                    difference: money(r.differenceTiyn),
                    time: r.createdAt.toLocaleString(
                      locale === "kk" ? "kk-KZ" : "ru-RU",
                      { timeZone: "Asia/Almaty" },
                    ),
                  };
                  return (
                    <p key={r.id} data-week-revision-decision={r.decision}>
                      {r.decision === "APPROVED"
                        ? t(
                            "Пересмотр №{n}: одобрен · {from} → {to} · разница {difference} · {time}",
                            vars,
                          )
                        : t(
                            "Пересмотр №{n}: отклонён · {from} → {to} · разница {difference} · {time}",
                            vars,
                          )}
                    </p>
                  );
                })}
              {d.weeklyEstimates.has(term.id) && (
                <p>
                  {t(
                    "Занятий с подтверждённой оплатой за первую неделю: {n}. По {end} включительно · предварительно {preliminary} · подтверждено {confirmed}",
                    {
                      n: d.weeklyEstimates.get(term.id)!.paidLessonCount,
                      end: day(d.weeklyEstimates.get(term.id)!.end),
                      preliminary: money(
                        d.weeklyEstimates.get(term.id)!.preliminary,
                      ),
                      confirmed: money(
                        d.weeklyEstimates.get(term.id)!.confirmed,
                      ),
                    },
                  )}
                  {isAdmin &&
                    d.weeklyEstimates.get(term.id)!.confirmed === 0n && (
                      <strong>
                        {" · "}
                        {t(
                          "Полный возврат недели требует проверки администратора.",
                        )}
                      </strong>
                    )}
                </p>
              )}
              {d.lessons
                .filter((l) => l.relationshipId === term.id)
                .map((l) => (
                  <div key={l.id}>
                    {day(l.localDate)} · {money(l.priceTiyn)} ·{" "}
                    {l.conducted ? t("Проведено") : t("Отменено")} ·{" "}
                    {l.priceSource === "AGREED_OVERRIDE"
                      ? t("Индивидуальная цена")
                      : t("Цена при зачислении")}
                    {d.events
                      .filter(
                        (e) => e.lessonId === l.id && e.kind !== "REVERSAL",
                      )
                      .map((e) => (
                        <p key={e.id}>
                          {e.kind === "REFUND" ? t("Возврат") : t("Оплата")}{" "}
                          {money(e.amountTiyn)} ·{" "}
                          {e.review
                            ? e.review.decision === "APPROVED"
                              ? t("Подтверждено")
                              : t("Отклонено")
                            : d.pendingReviews.has(e.id)
                              ? t("Ожидает подтверждения")
                              : t("На проверке")}
                        </p>
                      ))}
                    {!isAdmin &&
                      l.conducted &&
                      !d.events.some(
                        (e) => e.lessonId === l.id && e.kind === "PAYMENT",
                      ) && (
                        <FinanceForm
                          label={t("Подтвердить получение оплаты")}
                          body={{ action: "pay-lesson", lessonId: l.id }}
                        />
                      )}
                  </div>
                ))}
            </div>
          ))}
      </section>
      {!isAdmin && (
        <section>
          <h2 className="text-2xl font-semibold">
            {t("Отметить оплату занятий")}
          </h2>
          <p className="my-3 text-sm">
            {t(
              "Вы платите Synyp только за учеников, найденных через наш сайт. Если ученик вернулся в ту же группу, повторно платить комиссию не нужно. Ошиблись в сумме? Запишите возврат и верную оплату — история сохранится.",
            )}
          </p>
          {legacy.length ? (
            <FinanceForm
              label={t("Записать оплату")}
              repeatable
              body={{ action: "declare", reason: "PAYMENT_RECEIVED" }}
              fields={[
                {
                  name: "enrollmentId",
                  label: t("Ученик и группа"),
                  options: legacy.map((e) => ({
                    value: e.id,
                    label: `${groupTitle(e.application?.revision.title)} · ${e.id.slice(0, 8)}`,
                  })),
                },
                month,
                amount,
              ]}
            />
          ) : (
            <p>
              {weekly.length
                ? t(
                    "Занятия и оплаты учеников записывайте в форме «Записать занятие» выше.",
                  )
                : launch.length
                  ? t("Сейчас отмечать ничего не нужно.")
                  : t("Учеников с сайта пока нет.")}
            </p>
          )}
        </section>
      )}
      <section>
        <h2 className="text-2xl font-semibold">
          {t("Оплаты занятий и возвраты")}
        </h2>
        <p className="my-3">
          {t(
            "Ожидают проверки: {n}. Возврат привязан к исходной оплате и её месяцу услуги.",
            { n: pending },
          )}
        </p>
        {d.events.map((e) => (
          <article
            key={e.id}
            data-event-id={e.id}
            className="my-4 rounded-2xl border p-5"
          >
            <h3 className="font-semibold">
              {e.kind === "PAYMENT"
                ? t("Оплата")
                : e.kind === "REFUND"
                  ? t("Возврат")
                  : t("Сторно отклонённой декларации")}{" "}
              · {e.serviceMonth} · {money(e.amountTiyn)}
            </h3>
            <p className="text-xs break-all">
              {t("Операция {id} · зачисление {enrollment}", {
                id: e.id,
                enrollment: e.enrollmentId,
              })}
              {e.lessonId &&
                d.lessons.find((l) => l.id === e.lessonId)?.priceSource ===
                  "AGREED_OVERRIDE" &&
                t(
                  " · Индивидуальная цена: сверьте письменное соглашение с родителем.",
                )}
              {e.originalId
                ? t(" · исходная операция {id}", { id: e.originalId })
                : ""}
            </p>
            <p>
              {e.review
                ? e.review.decision === "APPROVED"
                  ? t("Проверена")
                  : t("Отклонена, записано сторно")
                : d.pendingReviews.has(e.id)
                  ? d.pendingReviews.get(e.id) === "APPROVED"
                    ? t(
                        "Одобрение запрошено, ожидает подтверждения администратора с кодом TOTP",
                      )
                    : t(
                        "Отклонение запрошено, ожидает подтверждения администратора с кодом TOTP",
                      )
                  : t("Ожидает проверки")}
            </p>
            {isAdmin && !e.review && d.pendingReviews.has(e.id) && (
              <p className="text-sm" data-testid="review-pending">
                {t(
                  "Решение подтверждается в инструменте администратора: {command}",
                  {
                    command: "npm run finance:admin -- reviews",
                  },
                )}
              </p>
            )}
            {isAdmin && !e.review && !d.pendingReviews.has(e.id) && (
              <div className="grid gap-3 md:grid-cols-2">
                <FinanceForm
                  label={t("Подтвердить декларацию")}
                  body={{
                    action: "review",
                    eventId: e.id,
                    decision: "APPROVED",
                    reason: "VERIFIED",
                  }}
                />
                <FinanceForm
                  label={t("Отклонить декларацию")}
                  body={{
                    action: "review",
                    eventId: e.id,
                    decision: "REJECTED",
                  }}
                  fields={[
                    {
                      name: "reason",
                      label: t("Причина"),
                      options: [
                        { value: "NOT_CONFIRMED", label: t("Не подтверждена") },
                        {
                          value: "DECLARATION_ERROR",
                          label: t("Ошибка декларации"),
                        },
                      ],
                    },
                  ]}
                />
              </div>
            )}
            {!isAdmin &&
              e.kind === "PAYMENT" &&
              e.review?.decision === "APPROVED" && (
                <details className="mt-3">
                  <summary>{t("Записать возврат / исправление")}</summary>
                  <FinanceForm
                    label={t("Записать возврат")}
                    repeatable
                    body={{ action: "refund", originalId: e.id }}
                    fields={[
                      amount,
                      {
                        name: "reason",
                        label: t("Причина"),
                        options: [
                          {
                            value: "REFUND_TO_PARENT",
                            label: t("Возврат родителю"),
                          },
                          {
                            value: "DECLARATION_ERROR",
                            label: t("Исправление ошибочной суммы"),
                          },
                        ],
                      },
                    ]}
                  />
                </details>
              )}
          </article>
        ))}
      </section>
      <section>
        <h2 className="text-2xl font-semibold">
          {t("Предварительный расчёт")}
        </h2>
        <p className="my-3 text-sm">
          {t(
            "Условия прежних зачислений сохранены. Подтверждённые начисления преподавателя объединяются в одну месячную ведомость.",
          )}
        </p>
        {d.preview.map((l) => (
          <div
            key={l.relationshipId + l.serviceMonth}
            className="my-2 rounded-xl border p-4"
          >
            <p>
              {t("{month} · связь {id} ·", {
                month: l.serviceMonth,
                id: l.relationshipId.slice(0, 8),
              })}
              {d.terms.find((t) => t.id === l.relationshipId)?.tariff ===
              "ONE_WEEK_LESSON_VALUE"
                ? t("Комиссия первой недели")
                : t("Исторический тариф · месяц {position} / {limit}", {
                    position: l.qualifyingPosition ?? "—",
                    limit: l.monthLimit,
                  })}
            </p>
            <p>
              {t(
                "Нетто {net} · комиссия {target} · ранее выставлено {previous} · разница {difference}",
                {
                  net: money(l.netTiyn),
                  target: money(l.targetTiyn),
                  previous: money(l.previousTiyn),
                  difference: money(l.amountTiyn),
                },
              )}
            </p>
          </div>
        ))}
        {isAdmin && (
          <>
            <p>
              {t(
                "Выпуск возможен после проверки всех деклараций. Уже выпущенная ведомость и её строки не изменяются. Для последующих корректировок укажите новый месяц выставления.",
              )}
            </p>
            {issueRequested ? (
              <p data-testid="statement-issue-pending">
                {t(
                  "Выпуск ведомости за {month} на сумму {amount} запрошен, ожидает подтверждения администратора с кодом TOTP: {command}",
                  {
                    month: d.pendingIssue!.billingMonth,
                    amount: money(d.pendingIssue!.expectedTotalTiyn),
                    command: "npm run finance:admin -- issue",
                  },
                )}
              </p>
            ) : (
              <>
                {d.pendingIssue && (
                  <p data-testid="statement-issue-stale">
                    {t(
                      "Расчёт изменился после запроса выпуска за {month}. Запросите ведомость заново.",
                      { month: d.pendingIssue.billingMonth },
                    )}
                  </p>
                )}
                <FinanceForm
                  label={t("Выпустить ведомость")}
                  repeatable
                  body={{ action: "issue", teacherId: d.owner.id }}
                  fields={[
                    {
                      name: "billingMonth",
                      label: t("Месяц выставления"),
                      type: "month",
                    },
                  ]}
                />
              </>
            )}
          </>
        )}
      </section>
      <section>
        <h2 className="text-2xl font-semibold">
          {t("Ведомости и банковские переводы")}
        </h2>
        <p className="my-3 text-sm">
          {t(
            "Одна консолидированная ведомость на месяц. Это внутренний документ, не фискальный чек. Кредит автоматически засчитывается в старейший непогашенный долг. Заявленный перевод не считается полученным до подтверждения администратором.",
          )}
        </p>
        {!isAdmin && (
          <p className="rounded-xl bg-muted p-4 whitespace-pre-wrap">
            {process.env.PLATFORM_BANK_PAYMENT_DETAILS ||
              t(
                "Банковские реквизиты пока не настроены. Реальный перевод по тестовой ведомости не выполняйте.",
              )}
          </p>
        )}
        <nav
          className="my-5 flex flex-wrap gap-2"
          aria-label={t("Статусы платежей Synyp")}
        >
          {filters.map(([value, label]) => (
            <Link
              key={value}
              aria-current={filter === value ? "page" : undefined}
              className={`rounded-full px-4 py-2 text-sm font-bold shadow-sm ${filter === value ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "bg-card text-foreground hover:bg-muted"}`}
              href={lp(
                `${isAdmin ? `/admin/finance?teacher=${d.owner.id}&` : "/teacher/finance?"}status=${value}`,
              )}
            >
              {t(label)}
            </Link>
          ))}
        </nav>
        {!d.statements.length && (
          <p className="rounded-xl border border-dashed p-6">
            {t(
              "Ведомостей пока нет. Подтверждённая комиссия появится после проверки оплат и выпуска ведомости.",
            )}
          </p>
        )}
        {!!d.statements.length &&
          !d.statements.some((s) => matchesPaymentFilter(s, filter)) && (
            <p>{t("По этому фильтру ведомостей нет.")}</p>
          )}
        {d.statements
          .filter((s) => matchesPaymentFilter(s, filter))
          .map((s) => (
            <article
              key={s.id}
              id={`statement-${s.id}`}
              data-statement-id={s.id}
              className="my-6 rounded-2xl bg-card shadow-soft p-5"
            >
              <h3 className="text-xl font-bold">
                {t("Ведомость {month}", { month: s.billingMonth })}
              </h3>
              <StatusBadge tone={paymentView(s).tone}>
                {t(paymentView(s).label)}
              </StatusBadge>
              <p className="my-2 text-sm text-muted-foreground">
                {t(
                  "Срок оплаты пока не установлен. Условия оплаты будут указаны после согласования. Перевод учитывается после подтверждения поступления администратором.",
                )}
              </p>
              <p className="text-sm">
                {t("Код ведомости: {code}", { code: paymentCode(s.id) })}
              </p>
              <p className="text-xs break-all">{s.id}</p>
              <p>
                {t("Выставлено: {amount} · зачтено: {paid} · к оплате:", {
                  amount: money(s.amountTiyn),
                  paid: money(s.paidTiyn),
                })}{" "}
                <strong>{money(s.dueTiyn)}</strong>
              </p>
              {s.transfers.some((t) => !t.decision) && (
                <p className="my-2">
                  <StatusBadge tone="info">
                    {t("Перевод заявлен, ожидает подтверждения")}
                  </StatusBadge>
                  {!isAdmin && (
                    <span className="mt-2 block text-sm">
                      {t(
                        "Мы сверим поступление с банком и закроем ведомость в ближайшее время. Повторно переводить не нужно.",
                      )}
                    </span>
                  )}
                </p>
              )}
              {!isAdmin && toPay(s) > 0n && (
                <PaymentSteps statement={s} amount={money(toPay(s))} />
              )}
              <a
                href={`/api/finance/export?id=${s.id}${locale === "kk" ? "&lang=kk" : ""}`}
                className="text-primary-ink underline"
              >
                {t("Скачать внутреннюю ведомость CSV")}
              </a>
              <details className="my-3">
                <summary>{t("Неизменяемые строки и источники")}</summary>
                {s.lines.map((l) => (
                  <div key={l.id} className="my-2 border-t py-2 text-sm">
                    <p>
                      {t("{month} · связь {id} · строка {amount}", {
                        month: l.serviceMonth,
                        id: l.relationshipId.slice(0, 8),
                        amount: money(l.amountTiyn),
                      })}
                    </p>
                    <p>
                      {t(
                        "Нетто {net} · целевая комиссия {target} · ранее {previous} ·",
                        {
                          net: money(l.netTiyn),
                          target: money(l.targetTiyn),
                          previous: money(l.previousTiyn),
                        },
                      )}
                      {l.tariff === "ONE_WEEK_LESSON_VALUE"
                        ? t("Стоимость занятий первой недели")
                        : t("Историческая ставка {bps} bps", {
                            bps: l.rateBps,
                          })}
                    </p>
                    <p className="break-all">
                      {t("Источники: {list}", {
                        list: l.sources.map((x) => x.eventId).join(", "),
                      })}
                    </p>
                    {l.compensations.length > 0 && (
                      <p>
                        {t(
                          "Отмена зафиксирована отдельной компенсирующей записью.",
                        )}
                      </p>
                    )}
                  </div>
                ))}
              </details>
              {!s.cancelled && !isAdmin && s.amountTiyn > 0n && (
                <FinanceForm
                  label={t("Сообщить о банковском переводе")}
                  repeatable
                  body={{ action: "report-transfer", statementId: s.id }}
                  fields={[
                    amount,
                    {
                      name: "paymentDate",
                      label: t("Дата перевода"),
                      type: "date",
                    },
                  ]}
                />
              )}
              {s.transfers.map((tr) => (
                <div
                  key={tr.id}
                  data-transfer-id={tr.id}
                  className="my-4 rounded-xl bg-muted p-4"
                >
                  <p>
                    {t("Заявлен перевод {amount} от {date}: {state}", {
                      amount: money(tr.amountTiyn),
                      date: day(tr.paymentDate),
                      state: tr.decision
                        ? tr.decision.decision === "APPROVED"
                          ? t("Получение подтверждено")
                          : t("Отклонён")
                        : d.pendingTransfers.has(tr.id)
                          ? d.pendingTransfers.get(tr.id) === "APPROVED"
                            ? t(
                                "Подтверждение запрошено, ожидает подтверждения администратора с кодом TOTP",
                              )
                            : t(
                                "Отклонение запрошено, ожидает подтверждения администратора с кодом TOTP",
                              )
                          : t("Ожидает подтверждения банка администратором"),
                    })}
                  </p>
                  {isAdmin && !tr.decision && d.pendingTransfers.has(tr.id) && (
                    <p className="text-sm" data-testid="transfer-pending">
                      {t(
                        "Решение подтверждается в инструменте администратора: {command}",
                        { command: "npm run finance:admin -- transfers" },
                      )}
                    </p>
                  )}
                  {isAdmin &&
                    !tr.decision &&
                    !d.pendingTransfers.has(tr.id) && (
                      <>
                        <FinanceForm
                          label={t("Подтвердить поступление платформе")}
                          body={{
                            action: "review-transfer",
                            transferId: tr.id,
                            decision: "APPROVED",
                            reason: "BANK_RECEIPT",
                          }}
                          fields={[
                            {
                              name: "bankReference",
                              label: t(
                                "Уникальный идентификатор банковского поступления (без персональных данных)",
                              ),
                            },
                          ]}
                        />
                        <FinanceForm
                          label={t("Отклонить сообщение о переводе")}
                          body={{
                            action: "review-transfer",
                            transferId: tr.id,
                            decision: "REJECTED",
                            reason: "NOT_CONFIRMED",
                            bankReference: "",
                          }}
                        />
                      </>
                    )}
                </div>
              ))}
              {!s.cancelled && d.pendingActions.has(s.id) && (
                <p data-testid="statement-action-pending">
                  {d.pendingActions.get(s.id) === "CANCEL"
                    ? t(
                        "Отмена ведомости запрошена, ожидает подтверждения администратора с кодом TOTP",
                      )
                    : t(
                        "Закрытие спора запрошено, ожидает подтверждения администратора с кодом TOTP",
                      )}
                  {/* Команда инструмента администратора не переводится. */}
                  {isAdmin ? ": npm run finance:admin -- actions" : ""}
                </p>
              )}
              {!s.cancelled && !d.pendingActions.has(s.id) && (
                <div className="grid gap-3 md:grid-cols-2">
                  {!s.disputed ? (
                    <FinanceForm
                      label={t("Открыть спор")}
                      body={{
                        action: "statement-action",
                        statementId: s.id,
                        kind: "DISPUTE",
                        reason: "AMOUNT_DISAGREEMENT",
                      }}
                    />
                  ) : isAdmin ? (
                    <FinanceForm
                      label={t("Закрыть рассмотренный спор")}
                      body={{
                        action: "statement-action",
                        statementId: s.id,
                        kind: "RESOLVE",
                        reason: "REVIEW_COMPLETED",
                      }}
                    />
                  ) : null}
                  {isAdmin && (
                    <details>
                      <summary>
                        {t("Отмена с компенсирующими записями")}
                      </summary>
                      <p className="text-sm">
                        {t(
                          "Начисления будут заново доступны для следующей ведомости. Зачтённые средства вернутся в кредит. Отмена кредитовой ведомости с уже использованным кредитом запрещена.",
                        )}
                      </p>
                      <FinanceForm
                        label={t("Отменить ведомость")}
                        body={{
                          action: "statement-action",
                          statementId: s.id,
                          kind: "CANCEL",
                        }}
                        fields={[
                          {
                            name: "reason",
                            label: t("Причина"),
                            options: [
                              {
                                value: "DUPLICATE_STATEMENT",
                                label: t("Ошибочный выпуск"),
                              },
                              {
                                value: "WRONG_PERIOD",
                                label: t("Неверный период"),
                              },
                            ],
                          },
                        ]}
                      />
                    </details>
                  )}
                </div>
              )}
            </article>
          ))}
      </section>
    </main>
  );
}
