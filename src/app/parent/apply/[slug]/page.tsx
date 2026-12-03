import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { applicationPageUser } from "@/modules/applications/page-user";
import { applicationFormData } from "@/modules/applications/service";
import { DomainError } from "@/modules/auth/errors";
import {
  priceText,
  scheduleText,
  timezoneText,
} from "@/modules/catalog/presentation";
import { ApplicationForm } from "@/components/applications/forms";
import { getI18n } from "@/i18n/server";
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const user = await applicationPageUser("PARENT");
  const { t, lp, locale } = await getI18n();
  const data = await applicationFormData(
    await headers(),
    (await params).slug,
  ).catch((error) => {
    if (error instanceof DomainError && error.status === 404) notFound();
    throw error;
  });
  const { group, levels } = data;
  return (
    <main id="main">
      <Link
        className="text-sm font-semibold text-primary-ink underline"
        href={lp(`/groups/${(await params).slug}`)}
      >
        {t("← К описанию группы")}
      </Link>
      <h1 className="mt-3 text-3xl font-bold">
        {t("Заявка: {title}", { title: group.title })}
      </h1>
      <p className="mt-5 text-xl font-semibold">
        {t("{price} / месяц", { price: priceText(group.monthlyPriceTiyn) })}
      </p>
      <p className="mt-3">
        {scheduleText(group.schedule, locale)} ·{" "}
        {timezoneText(group.timezone, locale)}
      </p>
      {group.availableSeats > 0 ? (
        <ApplicationForm
          groupId={group.id}
          revisionId={group.revisionId}
          levels={levels.map((level) => ({ ...level, name: t(level.name) }))}
          needsPhone={!user.phone}
          city={user.city ?? ""}
        />
      ) : (
        <div className="mt-6 rounded-xl bg-muted p-5">
          <p>{t("Свободных мест пока нет. Приём заявок недоступен.")}</p>
          <Link
            className="mt-3 inline-block font-semibold text-primary-ink underline"
            href={lp("/groups")}
          >
            {t("Посмотреть другие группы")}
          </Link>
        </div>
      )}
    </main>
  );
}
