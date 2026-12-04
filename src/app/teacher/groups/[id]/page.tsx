import Link from "next/link";
import { headers } from "next/headers";
import { teachingPageUser } from "@/modules/teaching/page-user";
import { notFound } from "next/navigation";
import { teachingData, teachingOptions } from "@/modules/teaching/service";
import { DomainError } from "@/modules/auth/errors";
import { GroupEditor, GroupActions } from "@/components/teaching/forms";
import {
  stateText,
  flagText,
  translatedOptions,
} from "@/modules/teaching/presentation";
import type { GroupInput } from "@/modules/teaching/validation";
import { StatusNotice } from "@/components/ui/status-badge";
import { ShareGroup } from "@/components/catalog/share";
import { publicGroup } from "@/modules/catalog/service";
import { shareText } from "@/modules/catalog/presentation";
import { siteOrigin } from "@/modules/catalog/seo";
import { getI18n } from "@/i18n/server";
import { msg } from "@/i18n/core";

// Что исправить по причине отказа модератора (переводится при выводе).
const fixes: Record<string, string> = {
  CONTACTS: msg("уберите контакты и внешние ссылки"),
  INCOMPLETE: msg("дополните описание и условия занятий"),
  MISLEADING: msg("уточните недостоверные сведения"),
  POLICY_VIOLATION: msg(
    "приведите объявление в соответствие с правилами платформы",
  ),
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await teachingPageUser();
  const { t, lp, locale } = await getI18n();
  const h = await headers();
  const data = await teachingData(h, id).catch((error) => {
    if (error instanceof DomainError && error.status === 404) notFound();
    throw error;
  });
  const g = data.groups[0]!;
  const r = g.revisions[0];
  const options = translatedOptions(await teachingOptions(h), t);
  // Опубликованная группа: ссылка и готовый текст для родительских чатов.
  const listed =
    g.status === "PUBLISHED" && g.slug ? await publicGroup(g.slug) : null;
  const state = (status: string) => t(stateText[status] ?? status);
  const initial: GroupInput | undefined = r
    ? {
        title: r.title,
        description: r.description,
        subjectId: r.subjectId,
        levelId: r.levelId || "",
        examId: r.examId || "",
        examComponentId: r.examComponentId || "",
        format: r.format,
        cityId: r.cityId || "",
        venue: r.venue || "",
        teachingLanguage: r.teachingLanguage as GroupInput["teachingLanguage"],
        timezone: r.timezone as GroupInput["timezone"],
        startDate: r.startDate.toISOString().slice(0, 10),
        lessonPrice: r.lessonPriceTiyn
          ? `${r.lessonPriceTiyn / 100n}.${String(r.lessonPriceTiyn % 100n).padStart(2, "0")}`
          : undefined,
        monthlyPrice: `${r.monthlyPriceTiyn / 100n}.${String(r.monthlyPriceTiyn % 100n).padStart(2, "0")}`,
        trialLesson: r.trialLesson,
        capacity: r.proposedCapacity ?? g.capacity,
        schedule: r.schedule.map((s) => ({
          weekday: s.weekday,
          startMinute: s.startMinute,
          endMinute: s.endMinute,
        })),
      }
    : undefined;
  const fix =
    (r && fixes[data.rejectionReasons.get(r.id) || ""]) ||
    msg("проверьте содержание объявления");
  return (
    <main id="main">
      <h1 className="text-3xl font-bold">
        {r?.title || t("Настройки группы")}
      </h1>
      <p className="my-4 text-sm">
        {t("Группа: {group} · Редакция: {revision}", {
          group: state(g.status),
          revision: state(r?.status || "DRAFT"),
        })}
      </p>
      {r?.status === "PENDING_REVIEW" && (
        <StatusNotice tone="pending">
          {g.publishedRevisionId
            ? t(
                "На проверке. Группа отправлена на проверку. После одобрения она появится в каталоге. Пока доступна предыдущая одобренная версия.",
              )
            : t(
                "На проверке. Группа отправлена на проверку. После одобрения она появится в каталоге.",
              )}
        </StatusNotice>
      )}
      {r?.status === "REJECTED" && (
        <StatusNotice tone="danger">
          {t(
            "Нужны исправления: {fix}. Сохраните исправления и отправьте группу повторно.",
            { fix: t(fix) },
          )}
        </StatusNotice>
      )}
      {g.publishedRevisionId && (
        <p className="my-3 flex flex-wrap gap-x-5 gap-y-2 font-semibold text-primary-ink">
          <a className="underline" href="#group-editor">
            {t("Изменить группу")}
          </a>
          {g.status === "PUBLISHED" && (
            <Link className="underline" href={lp(`/groups/${g.slug}`)}>
              {t("Открыть в каталоге")}
            </Link>
          )}
        </p>
      )}
      {listed && (
        <section className="my-6 rounded-2xl bg-card p-5 shadow-soft">
          <h2 className="text-xl font-semibold">{t("Поделиться группой")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {t(
              "Отправьте ссылку в родительские чаты: WhatsApp покажет карточку с названием, временем, ценой и числом свободных мест.",
            )}
          </p>
          <ShareGroup
            url={new URL(lp(`/groups/${listed.slug}`), siteOrigin()).href}
            text={shareText(listed, locale)}
          />
        </section>
      )}
      {!!r?.contactFlags.length && (
        <p className="rounded-xl bg-sun p-4 text-sm text-sun-ink">
          {t(
            "Обнаружены возможные контакты: {flags}. Исправьте текст или отправьте на ручную проверку. Эта редакция не станет публичной автоматически.",
            {
              flags: r.contactFlags
                .map((f) => (flagText[f] ? t(flagText[f]) : f))
                .join(", "),
            },
          )}
        </p>
      )}
      <GroupActions
        key={`actions-${g.version}`}
        id={g.id}
        version={g.version}
        status={g.status}
        hasDraft={r?.status === "DRAFT"}
        seats={g.externallyOccupiedSeats}
      />
      {g.status !== "ARCHIVED" ? (
        <GroupEditor
          key={`editor-${g.version}`}
          id={g.id}
          version={g.version}
          initial={initial}
          pendingReview={r?.status === "PENDING_REVIEW"}
          options={options}
        />
      ) : (
        <p className="rounded-xl bg-muted p-6">
          {t("История группы сохранена. Изменения архивной группы недоступны.")}
        </p>
      )}
    </main>
  );
}
