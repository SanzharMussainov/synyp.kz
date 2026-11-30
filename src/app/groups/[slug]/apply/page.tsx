import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Marketplace } from "@/components/catalog/marketplace";
import { GuestApplicationForm } from "@/components/applications/forms";
import { currentUser } from "@/modules/auth/service";
import { publicApplicationForm } from "@/modules/applications/service";
import { DomainError } from "@/modules/auth/errors";
import { publicMetadata } from "@/modules/catalog/seo";
import { priceText, scheduleText } from "@/modules/catalog/presentation";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  return publicMetadata(
    "Заявка без регистрации",
    "Оставьте имя и WhatsApp: преподаватель напишет, если одобрит заявку.",
    `/groups/${(await params).slug}/apply`,
    false,
  );
}

// Заявка без аккаунта: имя и WhatsApp. Вошедший родитель подаёт обычную заявку.
export default async function GuestApply({ params }: Props) {
  const { slug } = await params;
  const user = await currentUser(await headers());
  if (user?.role === "PARENT") redirect(`/parent/apply/${slug}`);
  if (user) redirect(`/groups/${slug}`);
  const data = await publicApplicationForm(slug).catch((error) => {
    if (error instanceof DomainError && error.status === 404) notFound();
    throw error;
  });
  const { group, levels } = data;
  const login = `/login?next=${encodeURIComponent(`/parent/apply/${slug}`)}`;
  return (
    <Marketplace>
      <div className="mx-auto max-w-2xl pt-6">
        <Link
          className="text-sm font-semibold text-primary-ink underline"
          href={`/groups/${slug}`}
        >
          ← К описанию группы
        </Link>
        <h1 className="mt-3 text-3xl font-black tracking-tight">
          Заявка без регистрации: {group.title}
        </h1>
        <p className="mt-4 text-xl font-semibold">
          {priceText(group.monthlyPriceTiyn)} / месяц
        </p>
        <p className="mt-2">
          {scheduleText(group.schedule)} · {group.timezone}
        </p>
        <div className="mt-6 rounded-2xl bg-sun px-5 py-4 text-sm leading-relaxed text-sun-ink">
          <p className="font-bold">Хотите следить за статусом заявки?</p>
          <p className="mt-1">
            Зарегистрируйтесь: в кабинете будет видно, принял ли преподаватель
            заявку, а после занятий можно оставить отзыв. Без регистрации заявку
            тоже можно отправить, но статус на сайте вы не увидите — если
            преподаватель одобрит заявку, он сам напишет вам в WhatsApp.
          </p>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
            <Link href="/register" className="underline">
              Зарегистрироваться
            </Link>
            <Link href={login} className="underline">
              Войти
            </Link>
          </p>
        </div>
        {group.availableSeats > 0 ? (
          <GuestApplicationForm
            groupId={group.id}
            revisionId={group.revisionId}
            levels={levels}
          />
        ) : (
          <div className="mt-6 rounded-2xl bg-muted p-5">
            <p>Свободных мест пока нет. Приём заявок недоступен.</p>
            <Link
              className="mt-3 inline-block font-semibold text-primary-ink underline"
              href="/groups"
            >
              Посмотреть другие группы
            </Link>
          </div>
        )}
      </div>
    </Marketplace>
  );
}
