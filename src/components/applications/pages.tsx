import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { applicationPageUser } from "@/modules/applications/page-user";
import {
  applicationDetail,
  applicationList,
} from "@/modules/applications/service";
import {
  applicationStatus,
  enrollmentStatus,
  reasonText,
} from "@/modules/applications/presentation";
import { DomainError } from "@/modules/auth/errors";
import { formatPhone } from "@/modules/auth/phone";
import {
  priceText,
  scheduleText,
  dateText,
  timezoneText,
} from "@/modules/catalog/presentation";
import { ApplicationActions, PlannedLessonForm } from "./forms";
import { StatusBadge } from "@/components/ui/status-badge";
import { financeData } from "@/modules/finance/service";
import { money } from "@/modules/finance/calculation";
type Role = "PARENT" | "TEACHER";
// Зелёный значок — только для действующего участия: одобренная заявка
// с отменённым участием показывается нейтральной.
function applicationTone(
  status: string,
  enrollment?: string,
): "pending" | "neutral" | "success" {
  if (status === "PENDING") return "pending";
  if (status !== "APPROVED") return "neutral";
  return !enrollment || enrollment === "ACTIVE" ? "success" : "neutral";
}
export async function ApplicationsList({
  role,
  searchParams,
}: {
  role: Role;
  searchParams: Promise<{ page?: string; filter?: string }>;
}) {
  await applicationPageUser(role);
  const query = await searchParams;
  const page = Number(query.page || 1);
  if (!Number.isInteger(page) || page < 1 || page > 10000) notFound();
  const filter = ["new", "students"].includes(query.filter || "")
    ? query.filter!
    : "all";
  const result = await applicationList(await headers(), page, filter);
  const financial =
    role === "TEACHER" && result.items.length
      ? await financeData(await headers())
      : null;
  if (page > 1 && !result.items.length) notFound();
  const path =
    role === "PARENT" ? "/parent/applications" : "/teacher/applications";
  const listPath = role === "PARENT" ? "/parent" : "/teacher/applications";
  return (
    <main id="main">
      <h1 className="text-3xl font-bold">
        {role === "PARENT" ? "Мои заявки и занятия" : "Заявки и ученики"}
      </h1>
      <nav className="my-5 flex flex-wrap gap-2" aria-label="Разделы заявок">
        {(role === "PARENT"
          ? [
              ["all", "Все заявки"],
              ["new", "На рассмотрении"],
              ["students", "Одобренные"],
            ]
          : [
              ["all", "Все заявки"],
              ["new", "Новые"],
              ["students", "Ученики в группах"],
            ]
        ).map(([value, label]) => (
          <Link
            aria-current={filter === value ? "page" : undefined}
            className="rounded-full bg-card px-4 py-2 text-sm font-bold text-foreground shadow-sm hover:bg-muted aria-[current=page]:bg-foreground aria-[current=page]:text-background"
            href={value === "all" ? listPath : `${listPath}?filter=${value}`}
            key={value}
          >
            {label}
          </Link>
        ))}
      </nav>
      <p className="my-5 text-muted-foreground">
        {role === "PARENT"
          ? "Здесь можно следить за решением, увидеть контакты после одобрения и запросить отмену участия."
          : "Контакты родителя доступны только после одобрения и во время участия. До решения место не резервируется."}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {result.items.map((a) => (
          <article key={a.id} className="rounded-2xl bg-card shadow-soft p-5">
            <p className="text-xs text-muted-foreground">
              Заявка {a.id.slice(0, 8)} · {dateText(a.createdAt)}
            </p>
            <h2 className="mt-2 text-xl font-semibold">
              <Link href={`${path}/${a.id}`}>{a.revision.title}</Link>
            </h2>
            <p className="mt-2 text-sm">
              {a.relationship.parent.name}
              {a.relationship.parent.guest ? " (без регистрации)" : ""} · Начало
              группы: {dateText(a.revision.startDate)}
            </p>
            <StatusBadge tone={applicationTone(a.status, a.enrollment?.status)}>
              {applicationStatus[a.status]}
              {a.enrollment
                ? ` · ${enrollmentStatus[a.enrollment.status]}`
                : ""}
            </StatusBadge>
            {financial?.kind === "finance" &&
              financial.terms.find((term) => term.id === a.relationshipId)
                ?.tariff === "LAUNCH_FREE" && (
                <p className="mt-3 text-sm">
                  Комиссия Synyp: нет — ученик пришёл во время акции запуска.
                </p>
              )}
            {financial?.kind === "finance" &&
              financial.terms.find((term) => term.id === a.relationshipId)
                ?.tariff !== "LAUNCH_FREE" && (
                <div className="mt-3 space-y-2 text-sm">
                  <p>
                    Оплата занятий:{" "}
                    {financial.events.some(
                      (event) =>
                        event.relationshipId === a.relationshipId &&
                        event.kind === "PAYMENT" &&
                        event.review?.decision === "APPROVED",
                    )
                      ? "есть подтверждённые оплаты"
                      : financial.events.some(
                            (event) =>
                              event.relationshipId === a.relationshipId &&
                              event.kind === "PAYMENT" &&
                              !event.review,
                          )
                        ? "сведения ожидают проверки"
                        : "пока не отмечена"}
                    .
                  </p>
                  <p>
                    Комиссия Synyp:{" "}
                    {financial.weeklyEstimates.has(a.relationshipId) ? (
                      <>
                        предварительно{" "}
                        {money(
                          financial.weeklyEstimates.get(a.relationshipId)!
                            .preliminary,
                        )}
                        , подтверждено{" "}
                        {money(
                          financial.weeklyEstimates.get(a.relationshipId)!
                            .confirmed,
                        )}
                      </>
                    ) : financial.terms.find(
                        (term) => term.id === a.relationshipId,
                      )?.tariff === "LEGACY_THREE_MONTH_PERCENT" ? (
                      "исторический тариф — подробности в платежах Synyp"
                    ) : (
                      "расчёт появится после проведённых и оплаченных занятий"
                    )}
                    .
                  </p>
                </div>
              )}
            <Link
              className="mt-4 inline-block text-sm text-primary-ink underline"
              href={`${path}/${a.id}`}
            >
              Открыть заявку →
            </Link>
          </article>
        ))}
      </div>
      {!result.total && (
        <div className="rounded-xl border border-dashed p-8">
          <p>
            {filter === "all"
              ? "Пока нет заявок."
              : "В этом разделе пока ничего нет."}
          </p>
          {role === "PARENT" && filter === "all" && (
            <Link
              className="mt-3 inline-block font-semibold text-primary-ink underline"
              href="/groups"
            >
              Найти занятия в каталоге
            </Link>
          )}
        </div>
      )}
      <nav aria-label="Страницы заявок" className="mt-6 flex gap-5">
        {page > 1 && (
          <Link href={`${listPath}?filter=${filter}&page=${page - 1}`}>
            ← Назад
          </Link>
        )}
        {page * 20 < result.total && (
          <Link href={`${listPath}?filter=${filter}&page=${page + 1}`}>
            Далее →
          </Link>
        )}
      </nav>
    </main>
  );
}
export async function ApplicationPage({
  role,
  id,
}: {
  role: Role;
  id: string;
}) {
  await applicationPageUser(role);
  const a = await applicationDetail(await headers(), id).catch((error) => {
    if (error instanceof DomainError && error.status === 404) notFound();
    throw error;
  });
  return (
    <main id="main">
      <h1 className="text-3xl font-bold">{a.revision.title}</h1>
      <StatusBadge tone={applicationTone(a.status, a.enrollment?.status)}>
        {applicationStatus[a.status]}
        {a.enrollment ? ` · ${enrollmentStatus[a.enrollment.status]}` : ""}
      </StatusBadge>
      <p className="mt-2 text-sm text-muted-foreground">
        Заявка от {dateText(a.createdAt)} · Уровень:{" "}
        {a.educationLevel?.name || "не указан"}
      </p>
      {a.parentName && (
        <p className="mt-2 text-sm">
          Родитель: {a.parentName}
          {a.guest ? " · без регистрации" : ""}
        </p>
      )}
      {a.guest && role === "TEACHER" && (
        <p className="mt-4 rounded-2xl bg-sun px-5 py-4 text-sm text-sun-ink">
          Родитель оставил заявку без регистрации и не видит её статус на сайте.
          Телефон с WhatsApp откроется, когда вы одобрите заявку: напишите
          родителю сами. При отказе родитель уведомления не получит.
        </p>
      )}
      <section className="mt-6 rounded-2xl bg-card shadow-soft p-6">
        <h2 className="text-xl font-semibold">Условия на момент заявки</h2>
        <p className="mt-3">
          Начало группы по расписанию: {dateText(a.revision.startDate)}. Оплату
          занятий вы согласовываете с преподавателем напрямую.
        </p>
        <p className="mt-4 text-xl font-bold">
          {priceText(a.revision.monthlyPriceTiyn)} / месяц
        </p>
        <p className="mt-3">
          {scheduleText(a.revision.schedule)} ·{" "}
          {timezoneText(a.revision.timezone)}
        </p>
        <p className="mt-3">
          {a.revision.format === "ONLINE"
            ? "Онлайн"
            : `${a.revision.city?.name || ""}, ${a.revision.venue || ""}`}{" "}
          · {a.revision.teachingLanguage}
        </p>
        <p className="mt-4 whitespace-pre-line break-words">
          {a.revision.description}
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          Изменения объявления не переписывают этот снимок условий.
        </p>
      </section>
      <section className="mt-6 rounded-2xl bg-muted p-6">
        <h2 className="text-xl font-semibold">
          {role === "PARENT" ? "Контакты преподавателя" : "Контакты родителя"}
        </h2>
        {a.contact ? (
          <div className="mt-3 space-y-2 break-words">
            {a.contact.email && <p>Email: {a.contact.email}</p>}
            <p>
              Телефон / WhatsApp:{" "}
              {a.contact.phone ? formatPhone(a.contact.phone) : "не указан"}
            </p>
            {a.contact.phone && (
              <p>
                <a
                  className="font-semibold text-primary-ink underline"
                  href={`https://wa.me/${a.contact.phone.replace(/[^0-9]/g, "")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Написать в WhatsApp
                </a>
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Доступ только во время участия. Не передавайте контакты третьим
              лицам.
            </p>
          </div>
        ) : (
          <p className="mt-3 text-sm">
            Контакты скрыты. Они доступны после одобрения, только во время
            участия и при действующих аккаунтах.
          </p>
        )}
      </section>
      {a.decisionReason && (
        <p className="mt-4 text-sm">
          Причина решения: {reasonText[a.decisionReason]}
        </p>
      )}
      {a.enrollment?.cancellationReason && (
        <p className="mt-4 text-sm">
          Причина запроса отмены: {reasonText[a.enrollment.cancellationReason]}
        </p>
      )}
      {a.enrollment?.endedAt && (
        <p className="mt-4 text-sm">
          Участие завершено {dateText(a.enrollment.endedAt)}. Причина:{" "}
          {reasonText[a.enrollment.endedReason || "OTHER"]}.
        </p>
      )}
      <ApplicationActions
        key={a.version}
        id={a.id}
        version={a.version}
        status={a.status}
        enrollment={a.enrollment?.status || null}
        role={role}
      />
      {a.enrollment?.plannedFirstLessonDate && (
        <p className="my-4">
          Первое занятие запланировано на{" "}
          {dateText(a.enrollment.plannedFirstLessonDate)}.
        </p>
      )}
      {role === "TEACHER" &&
        a.status === "APPROVED" &&
        a.enrollment &&
        ["ACTIVE", "CANCELLATION_REQUESTED"].includes(a.enrollment.status) && (
          <PlannedLessonForm
            key={`plan-${a.version}`}
            id={a.id}
            version={a.version}
            date={a.enrollment.plannedFirstLessonDate
              ?.toISOString()
              .slice(0, 10)}
          />
        )}
      {role === "TEACHER" && a.commissionRateBps !== null && (
        <p className="mt-6 text-xs text-muted-foreground">
          Условия связи: {a.commissionRateBps / 100}% за первые{" "}
          {a.qualifyingMonthLimit} подходящих месяца. Повторное зачисление не
          сбрасывает период исторического тарифа.
        </p>
      )}
    </main>
  );
}
