import Link from "next/link";
import { headers } from "next/headers";
import { teachingPageUser } from "@/modules/teaching/page-user";
import { teachingData } from "@/modules/teaching/service";
import { PublicProfileEditor } from "@/components/teaching/forms";
import { stateText, flagText } from "@/modules/teaching/presentation";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { notFound } from "next/navigation";
import { TeacherFirstSteps } from "@/components/teaching/first-steps";
import { getI18n } from "@/i18n/server";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const user = await teachingPageUser();
  const { lp } = await getI18n();
  const query = await searchParams;
  const page = Number(query.page || 1);
  if (!Number.isInteger(page) || page < 1 || page > 10000) notFound();
  const { groups, profile, total } = await teachingData(
    await headers(),
    undefined,
    page,
  );
  if (page > 1 && !groups.length) notFound();
  const revision = profile.revisions[0];
  const reviewing = (g: (typeof groups)[number]) =>
    g.status === "PENDING_REVIEW" ||
    g.revisions[0]?.status === "PENDING_REVIEW";
  const published = groups.some((g) => g.status === "PUBLISHED");
  const steps = {
    phone: !!user.phone,
    profile: profile.publishedRevisionId
      ? ("approved" as const)
      : revision?.status === "PENDING_REVIEW"
        ? ("review" as const)
        : ("todo" as const),
    groupCreated: total > 0,
    group: published
      ? ("published" as const)
      : groups.some(reviewing)
        ? ("review" as const)
        : ("todo" as const),
    firstGroupId: groups.at(-1)?.id ?? null,
  };
  // Пока профиль не одобрен или нет опубликованной группы — шаги вместо общих слов.
  const onboarding = page === 1 && !(steps.profile === "approved" && published);
  return (
    <main id="main">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Мои группы</h1>
          <p className="mt-3 text-muted-foreground">
            Создавайте занятия и готовьте их к публикации.
          </p>
        </div>
        {!!groups.length && (
          <Button asChild>
            <Link href={lp("/teacher/groups/new")}>Создать группу</Link>
          </Button>
        )}
      </div>
      {onboarding ? (
        <TeacherFirstSteps state={steps} />
      ) : (
        <p className="my-5 rounded-xl bg-muted p-4 text-sm">
          Новые группы и изменения публикуются после проверки модератором.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map((g) => (
          <article key={g.id} className="rounded-2xl bg-card shadow-soft p-5">
            <StatusBadge
              tone={
                g.status === "PUBLISHED"
                  ? "success"
                  : g.status === "PENDING_REVIEW"
                    ? "pending"
                    : "neutral"
              }
            >
              {stateText[g.status]}
            </StatusBadge>
            <h2 className="text-xl font-semibold">
              <Link href={lp(`/teacher/groups/${g.id}`)}>
                {g.revisions[0]?.title || "Группа без редакции"}
              </Link>
            </h2>
            <p className="mt-3 text-sm">
              Последняя редакция: {stateText[g.revisions[0]?.status || "DRAFT"]}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Вместимость: {g.capacity} · Внешние места:{" "}
              {g.externallyOccupiedSeats}
              {" · Участников платформы: "}
              {g._count.relationships}
            </p>
            <Link
              href={lp(`/teacher/groups/${g.id}`)}
              className="mt-4 inline-block text-primary-ink underline"
            >
              Открыть группу →
            </Link>
          </article>
        ))}
      </div>
      {!groups.length && (
        <section className="rounded-2xl border border-dashed bg-card p-8 text-center sm:p-12">
          <h2 className="text-2xl font-semibold">У вас пока нет групп</h2>
          <p className="mx-auto my-4 max-w-md text-muted-foreground">
            Создайте объявление: расскажите о занятиях, выберите предмет и
            расписание, чтобы начать набор.
          </p>
          <Button asChild>
            <Link href={lp("/teacher/groups/new")}>Создать первую группу</Link>
          </Button>
        </section>
      )}
      {total > 20 && (
        <nav className="mt-6 flex gap-5" aria-label="Страницы моих групп">
          {page > 1 && (
            <Link href={lp(`/teacher?page=${page - 1}`)}>← Назад</Link>
          )}
          <span>Страница {page}</span>
          {page * 20 < total && (
            <Link href={lp(`/teacher?page=${page + 1}`)}>Далее →</Link>
          )}
        </nav>
      )}
      <div className="mt-8 text-sm">
        Публичный профиль:{" "}
        {revision ? stateText[revision.status] : "ещё не заполнен"}
        {!!revision?.contactFlags.length && (
          <p className="mt-2 text-sun-ink">
            Нужна ручная проверка:{" "}
            {revision.contactFlags.map((f) => flagText[f] || f).join(", ")}.
          </p>
        )}
      </div>
      <PublicProfileEditor
        key={profile.version}
        version={profile.version}
        name={revision?.displayName || profile.displayName}
        biography={revision?.biography || ""}
        hasDraft={revision?.status === "DRAFT"}
      />
    </main>
  );
}
