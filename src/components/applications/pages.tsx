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
  momentText,
  timezoneText,
} from "@/modules/catalog/presentation";
import { ApplicationActions, PlannedLessonForm } from "./forms";
import { StatusBadge } from "@/components/ui/status-badge";
import { financeData } from "@/modules/finance/service";
import { money } from "@/modules/finance/calculation";
import { getI18n } from "@/i18n/server";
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
  const { t, lp, locale } = await getI18n();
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
        {role === "PARENT" ? t("Мои заявки и занятия") : t("Заявки и ученики")}
      </h1>
      <nav
        className="my-5 flex flex-wrap gap-2"
        aria-label={t("Разделы заявок")}
      >
        {(role === "PARENT"
          ? [
              ["all", t("Все заявки")],
              ["new", t("На рассмотрении")],
              ["students", t("Одобренные")],
            ]
          : [
              ["all", t("Все заявки")],
              ["new", t("Новые")],
              ["students", t("Ученики в группах")],
            ]
        ).map(([value, label]) => (
          <Link
            aria-current={filter === value ? "page" : undefined}
            className="rounded-full bg-card px-4 py-2 text-sm font-bold text-foreground shadow-sm hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground aria-[current=page]:hover:bg-primary-hover"
            href={lp(
              value === "all" ? listPath : `${listPath}?filter=${value}`,
            )}
            key={value}
          >
            {label}
          </Link>
        ))}
      </nav>
      <p className="my-5 text-muted-foreground">
        {role === "PARENT"
          ? t(
              "Здесь можно следить за решением, увидеть контакты после одобрения и запросить отмену участия.",
            )
          : t(
              "Контакты родителя доступны только после одобрения и во время участия. До решения место не резервируется.",
            )}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {result.items.map((a) => (
          <article key={a.id} className="rounded-2xl bg-card shadow-soft p-5">
            <p className="text-xs text-muted-foreground">
              {t("Заявка {id} · {date}", {
                id: a.id.slice(0, 8),
                date: momentText(a.createdAt, locale),
              })}
            </p>
            <h2 className="mt-2 text-xl font-semibold">
              <Link href={lp(`${path}/${a.id}`)}>{a.revision.title}</Link>
            </h2>
            <p className="mt-2 text-sm">
              {a.relationship.parent.guest
                ? t("{name} (без регистрации) · Начало группы: {date}", {
                    name: a.relationship.parent.name,
                    date: dateText(a.revision.startDate, locale),
                  })
                : t("{name} · Начало группы: {date}", {
                    name: a.relationship.parent.name,
                    date: dateText(a.revision.startDate, locale),
                  })}
            </p>
            <StatusBadge tone={applicationTone(a.status, a.enrollment?.status)}>
              {t(applicationStatus[a.status] ?? "")}
              {a.enrollment
                ? ` · ${t(enrollmentStatus[a.enrollment.status] ?? "")}`
                : ""}
            </StatusBadge>
            {financial?.kind === "finance" &&
              financial.terms.find((term) => term.id === a.relationshipId)
                ?.tariff === "LAUNCH_FREE" && (
                <p className="mt-3 text-sm">
                  {t(
                    "Комиссия Synyp: нет — ученик пришёл во время акции запуска.",
                  )}
                </p>
              )}
            {financial?.kind === "finance" &&
              financial.terms.find((term) => term.id === a.relationshipId)
                ?.tariff !== "LAUNCH_FREE" && (
                <div className="mt-3 space-y-2 text-sm">
                  <p>
                    {financial.events.some(
                      (event) =>
                        event.relationshipId === a.relationshipId &&
                        event.kind === "PAYMENT" &&
                        event.review?.decision === "APPROVED",
                    )
                      ? t("Оплата занятий: есть подтверждённые оплаты.")
                      : financial.events.some(
                            (event) =>
                              event.relationshipId === a.relationshipId &&
                              event.kind === "PAYMENT" &&
                              !event.review,
                          )
                        ? t("Оплата занятий: сведения ожидают проверки.")
                        : t("Оплата занятий: пока не отмечена.")}
                  </p>
                  <p>
                    {financial.weeklyEstimates.has(a.relationshipId)
                      ? t(
                          "Комиссия Synyp: предварительно {preliminary}, подтверждено {confirmed}.",
                          {
                            preliminary: money(
                              financial.weeklyEstimates.get(a.relationshipId)!
                                .preliminary,
                            ),
                            confirmed: money(
                              financial.weeklyEstimates.get(a.relationshipId)!
                                .confirmed,
                            ),
                          },
                        )
                      : financial.terms.find(
                            (term) => term.id === a.relationshipId,
                          )?.tariff === "LEGACY_THREE_MONTH_PERCENT"
                        ? t(
                            "Комиссия Synyp: исторический тариф — подробности в платежах Synyp.",
                          )
                        : t(
                            "Комиссия Synyp: расчёт появится после проведённых и оплаченных занятий.",
                          )}
                  </p>
                </div>
              )}
            <Link
              className="mt-4 block w-fit text-sm text-primary-ink underline"
              href={lp(`${path}/${a.id}`)}
            >
              {t("Открыть заявку →")}
            </Link>
          </article>
        ))}
      </div>
      {!result.total && (
        <div className="rounded-xl border border-dashed p-8">
          <p>
            {filter === "all"
              ? t("Пока нет заявок.")
              : t("В этом разделе пока ничего нет.")}
          </p>
          {role === "PARENT" && filter === "all" && (
            <Link
              className="mt-3 inline-block font-semibold text-primary-ink underline"
              href={lp("/groups")}
            >
              {t("Найти занятия в каталоге")}
            </Link>
          )}
        </div>
      )}
      <nav aria-label={t("Страницы заявок")} className="mt-6 flex gap-5">
        {page > 1 && (
          <Link href={lp(`${listPath}?filter=${filter}&page=${page - 1}`)}>
            {t("← Назад")}
          </Link>
        )}
        {page * 20 < result.total && (
          <Link href={lp(`${listPath}?filter=${filter}&page=${page + 1}`)}>
            {t("Далее →")}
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
  const { t, locale } = await getI18n();
  const a = await applicationDetail(await headers(), id).catch((error) => {
    if (error instanceof DomainError && error.status === 404) notFound();
    throw error;
  });
  const reason = (code: string) => t(reasonText[code] ?? "");
  return (
    <main id="main">
      <h1 className="text-3xl font-bold">{a.revision.title}</h1>
      <StatusBadge tone={applicationTone(a.status, a.enrollment?.status)}>
        {t(applicationStatus[a.status] ?? "")}
        {a.enrollment
          ? ` · ${t(enrollmentStatus[a.enrollment.status] ?? "")}`
          : ""}
      </StatusBadge>
      <p className="mt-2 text-sm text-muted-foreground">
        {a.educationLevel?.name
          ? t("Заявка от {date} · Уровень: {level}", {
              date: momentText(a.createdAt, locale),
              level: t(a.educationLevel.name),
            })
          : t("Заявка от {date} · Уровень: не указан", {
              date: momentText(a.createdAt, locale),
            })}
      </p>
      {a.parentName && (
        <p className="mt-2 text-sm">
          {a.guest
            ? t("Родитель: {name} · без регистрации", { name: a.parentName })
            : t("Родитель: {name}", { name: a.parentName })}
        </p>
      )}
      {a.guest && role === "TEACHER" && (
        <p className="mt-4 rounded-2xl bg-sun px-5 py-4 text-sm text-sun-ink">
          {t(
            "Родитель оставил заявку без регистрации и не видит её статус на сайте. Телефон с WhatsApp откроется, когда вы одобрите заявку: напишите родителю сами. При отказе родитель уведомления не получит.",
          )}
        </p>
      )}
      <section className="mt-6 rounded-2xl bg-card shadow-soft p-6">
        <h2 className="text-xl font-semibold">
          {t("Условия на момент заявки")}
        </h2>
        {/* Дата кончается точкой («2027 г.»), поэтому оплата — отдельным абзацем. */}
        <p className="mt-3">
          {t("Начало группы по расписанию: {date}", {
            date: dateText(a.revision.startDate, locale),
          })}
        </p>
        <p className="mt-1">
          {role === "TEACHER"
            ? t("Оплату занятий родитель согласовывает с вами напрямую.")
            : t("Оплату занятий вы согласовываете с преподавателем напрямую.")}
        </p>
        <p className="mt-4 text-xl font-bold">
          {t("{price} / месяц", {
            price: priceText(a.revision.monthlyPriceTiyn),
          })}
        </p>
        <p className="mt-3">
          {scheduleText(a.revision.schedule, locale)} ·{" "}
          {timezoneText(a.revision.timezone, locale)}
        </p>
        <p className="mt-3">
          {a.revision.format === "ONLINE"
            ? t("Онлайн")
            : `${a.revision.city?.name ? t(a.revision.city.name) : ""}, ${a.revision.venue || ""}`}{" "}
          · {t(a.revision.teachingLanguage)}
        </p>
        <p className="mt-4 whitespace-pre-line break-words">
          {a.revision.description}
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          {t("Изменения объявления не переписывают этот снимок условий.")}
        </p>
      </section>
      <section className="mt-6 rounded-2xl bg-muted p-6">
        <h2 className="text-xl font-semibold">
          {role === "PARENT"
            ? t("Контакты преподавателя")
            : t("Контакты родителя")}
        </h2>
        {a.contact ? (
          <div className="mt-3 space-y-2 break-words">
            {a.contact.email && <p>Email: {a.contact.email}</p>}
            <p>
              {a.contact.phone
                ? t("Телефон / WhatsApp: {phone}", {
                    phone: formatPhone(a.contact.phone),
                  })
                : t("Телефон / WhatsApp: не указан")}
            </p>
            {a.contact.phone && (
              <p>
                <a
                  className="font-semibold text-primary-ink underline"
                  href={`https://wa.me/${a.contact.phone.replace(/[^0-9]/g, "")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t("Написать в WhatsApp")}
                </a>
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t(
                "Доступ только во время участия. Не передавайте контакты третьим лицам.",
              )}
            </p>
          </div>
        ) : (
          <p className="mt-3 text-sm">
            {t(
              "Контакты скрыты. Они доступны после одобрения, только во время участия и при действующих аккаунтах.",
            )}
          </p>
        )}
      </section>
      {a.decisionReason && (
        <p className="mt-4 text-sm">
          {t("Причина решения: {reason}", {
            reason: reason(a.decisionReason),
          })}
        </p>
      )}
      {a.enrollment?.cancellationReason && (
        <p className="mt-4 text-sm">
          {t("Причина запроса отмены: {reason}", {
            reason: reason(a.enrollment.cancellationReason),
          })}
        </p>
      )}
      {a.enrollment?.endedAt && (
        <p className="mt-4 text-sm">
          {t("Участие завершено: {date} · Причина: {reason}", {
            date: momentText(a.enrollment.endedAt, locale),
            reason: reason(a.enrollment.endedReason || "OTHER"),
          })}
        </p>
      )}
      <ApplicationActions
        key={a.version}
        id={a.id}
        version={a.version}
        status={a.status}
        enrollment={a.enrollment?.status || null}
        role={role}
        reasons={Object.fromEntries(
          Object.keys(reasonText).map((code) => [code, reason(code)]),
        )}
      />
      {a.enrollment?.plannedFirstLessonDate && (
        <p className="my-4">
          {t("Первое занятие запланировано: {date}", {
            date: dateText(a.enrollment.plannedFirstLessonDate, locale),
          })}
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
          {t(
            "Условия связи: {rate}% за первые {months} подходящих месяца. Повторное зачисление не сбрасывает период исторического тарифа.",
            {
              rate: a.commissionRateBps / 100,
              // Без лимита React раньше не выводил ничего — так и остаётся.
              months: a.qualifyingMonthLimit ?? "",
            },
          )}
        </p>
      )}
    </main>
  );
}
