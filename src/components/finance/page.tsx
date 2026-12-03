import Link from "next/link";
import { headers } from "next/headers";
import { forbidden, notFound } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import { financeData } from "@/modules/finance/service";
import { DomainError } from "@/modules/auth/errors";
import { money } from "@/modules/finance/calculation";
import { FinanceForm } from "./form";
import { getI18n } from "@/i18n/server";
import {
  paymentView,
  matchesPaymentFilter,
} from "@/modules/finance/payment-view";
import { StatusBadge } from "@/components/ui/status-badge";
const amount = {
  name: "amountKzt",
  label: "Сумма, ₸ (до двух знаков после запятой)",
};
const month = {
  name: "serviceMonth",
  label: "Месяц услуги",
  type: "month" as const,
};
export async function FinancePage({
  role,
  teacherId,
  filter = "all",
}: {
  role: "TEACHER" | "ADMIN";
  teacherId?: string;
  filter?: string;
}) {
  const user = await pageUser();
  if (user.role !== role) forbidden();
  const { lp } = await getI18n();
  const d = await financeData(await headers(), teacherId).catch((e) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  if (d.kind === "teachers")
    return (
      <main id="main">
        <h1 className="text-3xl font-bold">Финансы преподавателей</h1>
        <ul className="my-6 space-y-4">
          {d.items.map((t) => (
            <li key={t.id}>
              <Link
                className="text-primary-ink underline"
                href={lp(`/admin/finance?teacher=${t.id}`)}
              >
                {t.name} · {t.id.slice(0, 8)}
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
      ? "Начало недели: " + original
      : "Начало недели: " +
          current +
          " (после пересмотра; первоначально " +
          original +
          ")";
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
  return (
    <main id="main" className="space-y-8">
      <h1 className="text-3xl font-bold">
        {isAdmin ? "Финансы" : "Мои платежи Synyp"} · {d.owner.name}
      </h1>
      <p>
        Родитель оплачивает занятия вам напрямую. Здесь вы отмечаете оплаты
        занятий и видите комиссию Synyp за учеников, найденных через сайт.
        Комиссии за месяц объединяются в одну ведомость — её можно оплатить
        одним банковским переводом.
      </p>
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-muted p-5">
          К оплате по ведомостям
          <p className="text-xl font-bold">
            {money(d.statements.reduce((s, x) => s + x.dueTiyn, 0n))}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-5">
          Доступный кредит
          <p className="text-xl font-bold" data-testid="finance-credit">
            {money(d.creditTiyn)}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-5">
          Предварительная разница к следующей ведомости
          <p className="text-xl font-bold">
            {money(d.preview.reduce((s, x) => s + x.amountTiyn, 0n))}
          </p>
          <p className="text-xs">Включая ещё не проверенные операции.</p>
        </div>
      </section>
      {launch.length > 0 && (
        <section
          aria-labelledby="launch-free"
          className="rounded-2xl bg-mint p-5 text-mint-ink"
        >
          <h2 id="launch-free" className="text-xl font-semibold">
            Без комиссии: акция запуска
          </h2>
          <p className="mt-2">
            Эти ученики впервые подали заявку во время акции запуска. Комиссии
            Synyp за них нет — ни сейчас, ни потом. Отмечать их занятия и оплаты
            не нужно.
          </p>
          <ul className="mt-3 list-disc pl-6">
            {launch.map((e) => (
              <li key={e.relationshipId}>
                {e.relationship.parent.name || "Родитель"} ·{" "}
                {e.application?.revision.title || "Группа"}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 className="text-2xl font-semibold">Первая комиссионная неделя</h2>
        <p>
          Комиссия Synyp — стоимость первой недели фактически проведённых и
          оплаченных занятий каждого ученика, которого привела платформа.
          Оплачивается один раз.
        </p>
        <p>
          Три занятия по 3 000 ₸ в понедельник, среду и пятницу дают комиссию 9
          000 ₸. Со второй недели дополнительных начислений за этого ученика
          нет.
        </p>
        {!isAdmin && weekly.length > 0 && (
          <FinanceForm
            label="Записать занятие"
            repeatable
            body={{ action: "lesson" }}
            fields={[
              {
                name: "enrollmentId",
                label: "Зачисление",
                options: weekly.map((e) => ({
                  value: e.id,
                  label:
                    (e.application?.revision.title || "Группа") +
                    " · " +
                    e.id.slice(0, 8),
                })),
              },
              {
                name: "localDate",
                label: "Дата занятия в часовом поясе группы",
                type: "date",
              },
              { name: "startTime", label: "Время начала (ЧЧ:ММ)" },
              {
                name: "priceBasis",
                label: "Основание цены",
                options: [
                  { value: "ENROLLMENT_TERMS", label: "Условия зачисления" },
                  {
                    value: "WRITTEN_AGREEMENT",
                    label:
                      "Письменное соглашение с родителем, доступно для проверки",
                  },
                ],
              },
              amount,
              {
                name: "status",
                label: "Состояние занятия",
                options: [
                  { value: "PAID", label: "Проведено и оплачено" },
                  { value: "UNPAID", label: "Проведено, оплата ожидается" },
                  { value: "CANCELLED", label: "Отменено" },
                ],
              },
            ]}
          />
        )}
        {d.terms
          .filter((t) => t.tariff === "ONE_WEEK_LESSON_VALUE")
          .map((t) => (
            <div key={t.id} className="my-4">
              <strong>
                {d.enrollments.find((e) => e.relationshipId === t.id)
                  ?.relationship.parent.name || "Родитель"}{" "}
                ·{" "}
                {d.enrollments.find((e) => e.relationshipId === t.id)
                  ?.application?.revision.title || "Группа"}
              </strong>
              <p className="text-sm">
                Согласованная цена занятия:{" "}
                {t.agreedLessonTiyn === null
                  ? "не указана"
                  : money(t.agreedLessonTiyn)}
                . Оплаченные занятия и возвраты показаны ниже; итог первой
                недели рассчитан сервером.
              </p>
              <p>
                {t.weekStart
                  ? weekInForce(t.id, t.weekStart)
                  : d.weeklyEstimates.has(t.id)
                    ? "Начало недели предварительно: " +
                      d.weeklyEstimates.get(t.id)!.start +
                      " (закрепляется первой ведомостью)"
                    : "Первая оплата ожидает подтверждения"}{" "}
                · {t.agreedTimezone}
              </p>
              {isAdmin &&
                d.anchorReviews
                  .filter((r) => r.relationshipId === t.id)
                  .map((r) => (
                    <div
                      key={r.decisionKey}
                      data-week-revision={r.decisionKey}
                      className="my-3 rounded-xl border border-sun-line p-4"
                    >
                      <p role="alert">
                        <strong>
                          Пересмотр первой недели №{r.sequence}: подтверждено
                          занятие {r.proposedStart}, раньше действующего начала{" "}
                          {r.fixedStart}.
                        </strong>
                      </p>
                      <p>
                        Действующий период: {r.fixedStart} — {r.fixedEnd},
                        комиссия {money(r.currentTiyn)}.
                      </p>
                      <p>
                        Предлагаемый период: {r.proposedStart} — {r.proposedEnd}
                        , комиссия {money(r.proposedTiyn)}.
                      </p>
                      <p data-testid="week-revision-difference">
                        Изменение стоимости недели {money(r.differenceTiyn)} ·
                        уже выставлено по связи {money(r.billedTiyn)}
                      </p>
                      <p data-testid="week-revision-next-line">
                        Строка следующей ведомости при одобрении —{" "}
                        {money(r.nextLineTiyn)}
                      </p>
                      <ul className="my-2 list-disc pl-6 text-sm">
                        {r.lessons.map((l) => (
                          <li key={l.lessonId}>
                            {l.localDate} · {money(l.netTiyn)} ·{" "}
                            {l.previous && l.proposed
                              ? "в обоих периодах"
                              : l.proposed
                                ? "входит в новый период"
                                : l.previous
                                  ? "выходит из периода"
                                  : "вне обоих периодов"}
                          </li>
                        ))}
                      </ul>
                      <p className="text-sm">
                        Выпущенные ведомости не изменяются. После одобрения
                        разница войдёт в следующую ведомость.
                      </p>
                      {d.pendingRevisions.get(r.relationshipId)?.decisionKey ===
                      r.decisionKey ? (
                        <p data-testid="week-revision-pending">
                          {d.pendingRevisions.get(r.relationshipId)!
                            .decision === "APPROVED"
                            ? "Одобрение"
                            : "Отклонение"}{" "}
                          запрошено, ожидает подтверждения администратора с
                          кодом TOTP: npm run finance:admin -- revisions
                        </p>
                      ) : r.pendingDeclarations > 0 ? (
                        <p>
                          Сначала проверьте декларации этой связи (
                          {r.pendingDeclarations}).
                        </p>
                      ) : (
                        <div className="grid gap-3 md:grid-cols-2">
                          <FinanceForm
                            label="Одобрить пересмотр недели"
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
                            label="Отклонить пересмотр недели"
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
                                label: "Основание отказа",
                                options: [
                                  {
                                    value: "NOT_CONFIRMED",
                                    label: "Занятие не подтверждено",
                                  },
                                  {
                                    value: "DECLARATION_ERROR",
                                    label: "Ошибка декларации",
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
                .filter((r) => r.relationshipId === t.id)
                .map((r) => (
                  <p key={r.id} data-week-revision-decision={r.decision}>
                    Пересмотр №{r.sequence}:{" "}
                    {r.decision === "APPROVED" ? "одобрен" : "отклонён"} ·{" "}
                    {r.previousStart.toISOString().slice(0, 10)} →{" "}
                    {r.proposedStart.toISOString().slice(0, 10)} · разница{" "}
                    {money(r.differenceTiyn)} ·{" "}
                    {r.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                  </p>
                ))}
              {d.weeklyEstimates.has(t.id) && (
                <p>
                  Проведено и оплачено за первую неделю:{" "}
                  {d.weeklyEstimates.get(t.id)!.paidLessonCount} занятий. По{" "}
                  {d.weeklyEstimates.get(t.id)!.end} включительно ·
                  предварительно{" "}
                  {money(d.weeklyEstimates.get(t.id)!.preliminary)} ·
                  подтверждено {money(d.weeklyEstimates.get(t.id)!.confirmed)}
                  {isAdmin && d.weeklyEstimates.get(t.id)!.confirmed === 0n && (
                    <strong>
                      {" "}
                      · Полный возврат недели требует проверки администратора.
                    </strong>
                  )}
                </p>
              )}
              {d.lessons
                .filter((l) => l.relationshipId === t.id)
                .map((l) => (
                  <div key={l.id}>
                    {l.localDate.toISOString().slice(0, 10)} ·{" "}
                    {money(l.priceTiyn)} ·{" "}
                    {l.conducted ? "Проведено" : "Отменено"} ·{" "}
                    {l.priceSource === "AGREED_OVERRIDE"
                      ? "Индивидуальная цена"
                      : "Цена при зачислении"}
                    {d.events
                      .filter(
                        (e) => e.lessonId === l.id && e.kind !== "REVERSAL",
                      )
                      .map((e) => (
                        <p key={e.id}>
                          {e.kind === "REFUND" ? "Возврат" : "Оплата"}{" "}
                          {money(e.amountTiyn)} ·{" "}
                          {e.review
                            ? e.review.decision === "APPROVED"
                              ? "Подтверждено"
                              : "Отклонено"
                            : d.pendingReviews.has(e.id)
                              ? "Ожидает подтверждения"
                              : "На проверке"}
                        </p>
                      ))}
                    {!isAdmin &&
                      l.conducted &&
                      !d.events.some(
                        (e) => e.lessonId === l.id && e.kind === "PAYMENT",
                      ) && (
                        <FinanceForm
                          label="Подтвердить получение оплаты"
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
          <h2 className="text-2xl font-semibold">Отметить оплату занятий</h2>
          <p className="my-3 text-sm">
            Вы платите Synyp только за учеников, найденных через наш сайт. Если
            ученик вернулся в ту же группу, повторно платить комиссию не нужно.
            Ошиблись в сумме? Запишите возврат и верную оплату — история
            сохранится.
          </p>
          {legacy.length ? (
            <FinanceForm
              label="Записать оплату"
              repeatable
              body={{ action: "declare", reason: "PAYMENT_RECEIVED" }}
              fields={[
                {
                  name: "enrollmentId",
                  label: "Ученик и группа",
                  options: legacy.map((e) => ({
                    value: e.id,
                    label: `${e.application?.revision.title || "Группа"} · ${e.id.slice(0, 8)}`,
                  })),
                },
                month,
                amount,
              ]}
            />
          ) : (
            <p>Платформенных зачислений пока нет.</p>
          )}
        </section>
      )}
      <section>
        <h2 className="text-2xl font-semibold">Оплаты занятий и возвраты</h2>
        <p className="my-3">
          Ожидают проверки: {pending}. Возврат привязан к исходной оплате и её
          месяцу услуги.
        </p>
        {d.events.map((e) => (
          <article
            key={e.id}
            data-event-id={e.id}
            className="my-4 rounded-2xl border p-5"
          >
            <h3 className="font-semibold">
              {e.kind === "PAYMENT"
                ? "Оплата"
                : e.kind === "REFUND"
                  ? "Возврат"
                  : "Сторно отклонённой декларации"}{" "}
              · {e.serviceMonth} · {money(e.amountTiyn)}
            </h3>
            <p className="text-xs break-all">
              Операция {e.id} · зачисление {e.enrollmentId}
              {e.lessonId &&
                d.lessons.find((l) => l.id === e.lessonId)?.priceSource ===
                  "AGREED_OVERRIDE" &&
                " · Индивидуальная цена: сверьте письменное соглашение с родителем."}
              {e.originalId ? ` · исходная операция ${e.originalId}` : ""}
            </p>
            <p>
              {e.review
                ? e.review.decision === "APPROVED"
                  ? "Проверена"
                  : "Отклонена, записано сторно"
                : d.pendingReviews.has(e.id)
                  ? (d.pendingReviews.get(e.id) === "APPROVED"
                      ? "Одобрение"
                      : "Отклонение") +
                    " запрошено, ожидает подтверждения администратора с кодом TOTP"
                  : "Ожидает проверки"}
            </p>
            {isAdmin && !e.review && d.pendingReviews.has(e.id) && (
              <p className="text-sm" data-testid="review-pending">
                Решение подтверждается в инструменте администратора: npm run
                finance:admin -- reviews
              </p>
            )}
            {isAdmin && !e.review && !d.pendingReviews.has(e.id) && (
              <div className="grid gap-3 md:grid-cols-2">
                <FinanceForm
                  label="Подтвердить декларацию"
                  body={{
                    action: "review",
                    eventId: e.id,
                    decision: "APPROVED",
                    reason: "VERIFIED",
                  }}
                />
                <FinanceForm
                  label="Отклонить декларацию"
                  body={{
                    action: "review",
                    eventId: e.id,
                    decision: "REJECTED",
                  }}
                  fields={[
                    {
                      name: "reason",
                      label: "Причина",
                      options: [
                        { value: "NOT_CONFIRMED", label: "Не подтверждена" },
                        {
                          value: "DECLARATION_ERROR",
                          label: "Ошибка декларации",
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
                  <summary>Записать возврат / исправление</summary>
                  <FinanceForm
                    label="Записать возврат"
                    repeatable
                    body={{ action: "refund", originalId: e.id }}
                    fields={[
                      amount,
                      {
                        name: "reason",
                        label: "Причина",
                        options: [
                          {
                            value: "REFUND_TO_PARENT",
                            label: "Возврат родителю",
                          },
                          {
                            value: "DECLARATION_ERROR",
                            label: "Исправление ошибочной суммы",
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
        <h2 className="text-2xl font-semibold">Предварительный расчёт</h2>
        <p className="my-3 text-sm">
          Условия прежних зачислений сохранены. Подтверждённые начисления
          преподавателя объединяются в одну месячную ведомость.
        </p>
        {d.preview.map((l) => (
          <div
            key={l.relationshipId + l.serviceMonth}
            className="my-2 rounded-xl border p-4"
          >
            <p>
              {l.serviceMonth} · связь {l.relationshipId.slice(0, 8)} ·
              {d.terms.find((t) => t.id === l.relationshipId)?.tariff ===
              "ONE_WEEK_LESSON_VALUE"
                ? "Комиссия первой недели"
                : "Исторический тариф · месяц " +
                  (l.qualifyingPosition ?? "—") +
                  " / " +
                  l.monthLimit}
            </p>
            <p>
              Нетто {money(l.netTiyn)} · комиссия {money(l.targetTiyn)} · ранее
              выставлено {money(l.previousTiyn)} · разница {money(l.amountTiyn)}
            </p>
          </div>
        ))}
        {isAdmin && (
          <>
            <p>
              Выпуск возможен после проверки всех деклараций. Уже выпущенная
              ведомость и её строки не изменяются. Для последующих корректировок
              укажите новый месяц выставления.
            </p>
            {issueRequested ? (
              <p data-testid="statement-issue-pending">
                Выпуск ведомости за {d.pendingIssue!.billingMonth} на сумму{" "}
                {money(d.pendingIssue!.expectedTotalTiyn)} запрошен, ожидает
                подтверждения администратора с кодом TOTP: npm run finance:admin
                -- issue
              </p>
            ) : (
              <>
                {d.pendingIssue && (
                  <p data-testid="statement-issue-stale">
                    Расчёт изменился после запроса выпуска за{" "}
                    {d.pendingIssue.billingMonth}. Запросите ведомость заново.
                  </p>
                )}
                <FinanceForm
                  label="Выпустить ведомость"
                  repeatable
                  body={{ action: "issue", teacherId: d.owner.id }}
                  fields={[
                    {
                      name: "billingMonth",
                      label: "Месяц выставления",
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
          Ведомости и банковские переводы
        </h2>
        <p className="my-3 text-sm">
          Одна консолидированная ведомость на месяц. Это внутренний документ, не
          фискальный чек. Кредит автоматически засчитывается в старейший
          непогашенный долг. Заявленный перевод не считается полученным до
          подтверждения администратором.
        </p>
        {!isAdmin && (
          <p className="rounded-xl bg-muted p-4 whitespace-pre-wrap">
            {process.env.PLATFORM_BANK_PAYMENT_DETAILS ||
              "Банковские реквизиты пока не настроены. Реальный перевод по тестовой ведомости не выполняйте."}
          </p>
        )}
        <nav
          className="my-5 flex flex-wrap gap-2"
          aria-label="Статусы платежей Synyp"
        >
          {[
            ["all", "Все ведомости"],
            ["pending", "Ожидают оплаты"],
            ["partial", "Частично оплачено"],
            ["paid", "Оплачено"],
            ["disputed", "Спорные"],
            ["history", "История платежей"],
          ].map(([value, label]) => (
            <Link
              key={value}
              aria-current={filter === value ? "page" : undefined}
              className="rounded-full bg-card shadow-sm font-bold px-4 py-2 text-sm text-foreground hover:bg-muted"
              href={lp(
                `${isAdmin ? `/admin/finance?teacher=${d.owner.id}&` : "/teacher/finance?"}status=${value}`,
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
        {!d.statements.length && (
          <p className="rounded-xl border border-dashed p-6">
            Ведомостей пока нет. Подтверждённая комиссия появится после проверки
            оплат и выпуска ведомости.
          </p>
        )}
        {!!d.statements.length &&
          !d.statements.some((s) => matchesPaymentFilter(s, filter)) && (
            <p>По этому фильтру ведомостей нет.</p>
          )}
        {d.statements
          .filter((s) => matchesPaymentFilter(s, filter))
          .map((s) => (
            <article
              key={s.id}
              data-statement-id={s.id}
              className="my-6 rounded-2xl bg-card shadow-soft p-5"
            >
              <h3 className="text-xl font-bold">Ведомость {s.billingMonth}</h3>
              <StatusBadge tone={paymentView(s).tone}>
                {paymentView(s).label}
              </StatusBadge>
              <p className="my-2 text-sm text-muted-foreground">
                Срок оплаты пока не установлен. Условия оплаты будут указаны
                после согласования. Перевод учитывается после подтверждения
                поступления администратором.
              </p>
              <p className="text-xs break-all">{s.id}</p>
              <p>
                Выставлено: {money(s.amountTiyn)} · зачтено: {money(s.paidTiyn)}{" "}
                · к оплате: <strong>{money(s.dueTiyn)}</strong>
              </p>
              {s.transfers.some((t) => !t.decision) && (
                <p className="my-2">
                  <StatusBadge tone="info">
                    Перевод заявлен, ожидает подтверждения
                  </StatusBadge>
                </p>
              )}
              <a
                href={`/api/finance/export?id=${s.id}`}
                className="text-primary-ink underline"
              >
                Скачать внутреннюю ведомость CSV
              </a>
              <details className="my-3">
                <summary>Неизменяемые строки и источники</summary>
                {s.lines.map((l) => (
                  <div key={l.id} className="my-2 border-t py-2 text-sm">
                    <p>
                      {l.serviceMonth} · связь {l.relationshipId.slice(0, 8)} ·
                      строка {money(l.amountTiyn)}
                    </p>
                    <p>
                      Нетто {money(l.netTiyn)} · целевая комиссия{" "}
                      {money(l.targetTiyn)} · ранее {money(l.previousTiyn)} ·
                      {l.tariff === "ONE_WEEK_LESSON_VALUE"
                        ? "Стоимость занятий первой недели"
                        : "Историческая ставка " + l.rateBps + " bps"}
                    </p>
                    <p className="break-all">
                      Источники: {l.sources.map((x) => x.eventId).join(", ")}
                    </p>
                    {l.compensations.length > 0 && (
                      <p>
                        Отмена зафиксирована отдельной компенсирующей записью.
                      </p>
                    )}
                  </div>
                ))}
              </details>
              {!s.cancelled && !isAdmin && s.amountTiyn > 0n && (
                <FinanceForm
                  label="Сообщить о банковском переводе"
                  repeatable
                  body={{ action: "report-transfer", statementId: s.id }}
                  fields={[
                    amount,
                    {
                      name: "paymentDate",
                      label: "Дата перевода",
                      type: "date",
                    },
                  ]}
                />
              )}
              {s.transfers.map((t) => (
                <div
                  key={t.id}
                  data-transfer-id={t.id}
                  className="my-4 rounded-xl bg-muted p-4"
                >
                  <p>
                    Заявлен перевод {money(t.amountTiyn)} от {t.paymentDate}:{" "}
                    {t.decision
                      ? t.decision.decision === "APPROVED"
                        ? "Получение подтверждено"
                        : "Отклонён"
                      : d.pendingTransfers.has(t.id)
                        ? (d.pendingTransfers.get(t.id) === "APPROVED"
                            ? "Подтверждение"
                            : "Отклонение") +
                          " запрошено, ожидает подтверждения администратора с кодом TOTP"
                        : "Ожидает подтверждения банка администратором"}
                  </p>
                  {isAdmin && !t.decision && d.pendingTransfers.has(t.id) && (
                    <p className="text-sm" data-testid="transfer-pending">
                      Решение подтверждается в инструменте администратора: npm
                      run finance:admin -- transfers
                    </p>
                  )}
                  {isAdmin && !t.decision && !d.pendingTransfers.has(t.id) && (
                    <>
                      <FinanceForm
                        label="Подтвердить поступление платформе"
                        body={{
                          action: "review-transfer",
                          transferId: t.id,
                          decision: "APPROVED",
                          reason: "BANK_RECEIPT",
                        }}
                        fields={[
                          {
                            name: "bankReference",
                            label:
                              "Уникальный идентификатор банковского поступления (без персональных данных)",
                          },
                        ]}
                      />
                      <FinanceForm
                        label="Отклонить сообщение о переводе"
                        body={{
                          action: "review-transfer",
                          transferId: t.id,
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
                    ? "Отмена ведомости"
                    : "Закрытие спора"}{" "}
                  запрошено, ожидает подтверждения администратора с кодом TOTP
                  {isAdmin ? ": npm run finance:admin -- actions" : ""}
                </p>
              )}
              {!s.cancelled && !d.pendingActions.has(s.id) && (
                <div className="grid gap-3 md:grid-cols-2">
                  {!s.disputed ? (
                    <FinanceForm
                      label="Открыть спор"
                      body={{
                        action: "statement-action",
                        statementId: s.id,
                        kind: "DISPUTE",
                        reason: "AMOUNT_DISAGREEMENT",
                      }}
                    />
                  ) : isAdmin ? (
                    <FinanceForm
                      label="Закрыть рассмотренный спор"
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
                      <summary>Отмена с компенсирующими записями</summary>
                      <p className="text-sm">
                        Начисления будут заново доступны для следующей
                        ведомости. Зачтённые средства вернутся в кредит. Отмена
                        кредитовой ведомости с уже использованным кредитом
                        запрещена.
                      </p>
                      <FinanceForm
                        label="Отменить ведомость"
                        body={{
                          action: "statement-action",
                          statementId: s.id,
                          kind: "CANCEL",
                        }}
                        fields={[
                          {
                            name: "reason",
                            label: "Причина",
                            options: [
                              {
                                value: "DUPLICATE_STATEMENT",
                                label: "Ошибочный выпуск",
                              },
                              {
                                value: "WRONG_PERIOD",
                                label: "Неверный период",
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
