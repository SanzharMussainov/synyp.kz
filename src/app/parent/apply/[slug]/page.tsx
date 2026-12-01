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
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const user = await applicationPageUser("PARENT");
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
        href={`/groups/${(await params).slug}`}
      >
        ← К описанию группы
      </Link>
      <h1 className="mt-3 text-3xl font-bold">Заявка: {group.title}</h1>
      <p className="mt-5 text-xl font-semibold">
        {priceText(group.monthlyPriceTiyn)} / месяц
      </p>
      <p className="mt-3">
        {scheduleText(group.schedule)} · {timezoneText(group.timezone)}
      </p>
      {group.availableSeats > 0 ? (
        <ApplicationForm
          groupId={group.id}
          revisionId={group.revisionId}
          levels={levels}
          needsPhone={!user.phone}
          city={user.city ?? ""}
        />
      ) : (
        <div className="mt-6 rounded-xl bg-muted p-5">
          <p>Свободных мест пока нет. Приём заявок недоступен.</p>
          <Link
            className="mt-3 inline-block font-semibold text-primary-ink underline"
            href="/groups"
          >
            Посмотреть другие группы
          </Link>
        </div>
      )}
    </main>
  );
}
