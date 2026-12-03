import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Marketplace } from "@/components/catalog/marketplace";
import { GuestApplicationForm } from "@/components/applications/forms";
import { currentUser } from "@/modules/auth/service";
import { publicApplicationForm } from "@/modules/applications/service";
import { DomainError } from "@/modules/auth/errors";
import { publicMetadata } from "@/modules/catalog/seo";
import {
  priceText,
  scheduleText,
  timezoneText,
} from "@/modules/catalog/presentation";
import { getI18n } from "@/i18n/server";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const { t } = await getI18n();
  return publicMetadata(
    t("Заявка без регистрации"),
    t("Оставьте имя и WhatsApp: преподаватель напишет, если одобрит заявку."),
    `/groups/${(await params).slug}/apply`,
    false,
  );
}

// Заявка без аккаунта: имя и WhatsApp. Вошедший родитель подаёт обычную заявку.
export default async function GuestApply({ params }: Props) {
  const { slug } = await params;
  const { t, lp, locale } = await getI18n();
  const user = await currentUser(await headers());
  if (user?.role === "PARENT") redirect(lp(`/parent/apply/${slug}`));
  if (user) redirect(lp(`/groups/${slug}`));
  const data = await publicApplicationForm(slug).catch((error) => {
    if (error instanceof DomainError && error.status === 404) notFound();
    throw error;
  });
  const { group, levels } = data;
  // После входа — обратно на форму на том же языке.
  const login = lp(
    `/login?next=${encodeURIComponent(lp(`/parent/apply/${slug}`))}`,
  );
  return (
    <Marketplace>
      <div className="mx-auto max-w-2xl pt-6">
        <Link
          className="text-sm font-semibold text-primary-ink underline"
          href={lp(`/groups/${slug}`)}
        >
          {t("← К описанию группы")}
        </Link>
        <h1 className="mt-3 text-3xl font-black tracking-tight">
          {t("Заявка без регистрации: {title}", { title: group.title })}
        </h1>
        <p className="mt-4 text-xl font-semibold">
          {t("{price} / месяц", { price: priceText(group.monthlyPriceTiyn) })}
        </p>
        <p className="mt-2">
          {scheduleText(group.schedule, locale)} ·{" "}
          {timezoneText(group.timezone, locale)}
        </p>
        <div className="mt-6 rounded-2xl bg-sun px-5 py-4 text-sm leading-relaxed text-sun-ink">
          <p className="font-bold">{t("Хотите следить за статусом заявки?")}</p>
          <p className="mt-1">
            {t(
              "Зарегистрируйтесь — в кабинете будет видно решение преподавателя. Без регистрации статус не виден: если преподаватель одобрит заявку, он напишет вам в WhatsApp.",
            )}
          </p>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
            <Link href={lp("/register")} className="underline">
              {t("Зарегистрироваться")}
            </Link>
            <Link href={login} className="underline">
              {t("Войти")}
            </Link>
          </p>
        </div>
        {group.availableSeats > 0 ? (
          <GuestApplicationForm
            groupId={group.id}
            revisionId={group.revisionId}
            levels={levels.map((level) => ({ ...level, name: t(level.name) }))}
          />
        ) : (
          <div className="mt-6 rounded-2xl bg-muted p-5">
            <p>{t("Свободных мест пока нет. Приём заявок недоступен.")}</p>
            <Link
              className="mt-3 inline-block font-semibold text-primary-ink underline"
              href={lp("/groups")}
            >
              {t("Посмотреть другие группы")}
            </Link>
          </div>
        )}
      </div>
    </Marketplace>
  );
}
