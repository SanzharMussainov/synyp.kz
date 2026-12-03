import { db } from "@/lib/db";
import { headers } from "next/headers";
import Link from "next/link";
import { currentUser } from "@/modules/auth/service";
import { getI18n } from "@/i18n/server";
import { ContributionForm } from "./form";
import { Reason } from "./dashboard";
export async function PublicReviews({
  slug,
  page = 1,
}: {
  slug: string;
  page?: number;
}) {
  const profile = await db.teacherProfile.findUnique({
    where: { slug },
    select: { userId: true },
  });
  if (!profile) return null;
  const reviews = await db.teacherContribution.findMany({
    where: { teacherId: profile.userId, status: "APPROVED", kind: "REVIEW" },
    select: {
      id: true,
      author: true,
      stars: true,
      body: true,
      parentId: true,
      decidedAt: true,
    },
    orderBy: [{ decidedAt: "desc" }, { id: "desc" }],
    take: 21,
    skip: (page - 1) * 20,
  });
  const shown = reviews.slice(0, 20);
  const replies = await db.teacherContribution.findMany({
    where: {
      teacherId: profile.userId,
      status: "APPROVED",
      kind: "REPLY",
      parentId: { in: shown.map((row) => row.parentId!) },
    },
    select: { id: true, body: true, parentId: true },
  });
  const actor = await currentUser(await headers());
  const { t, lp, locale } = await getI18n();
  const flag = (id: string) =>
    actor &&
    actor.role !== "ADMIN" && (
      <details className="mt-3 text-sm">
        <summary>{t("Пожаловаться")}</summary>
        <ContributionForm id={id} action="complain" label={t("Подать жалобу")}>
          <Reason />
        </ContributionForm>
      </details>
    );
  return (
    <section className="mt-8" aria-label={t("Отзывы родителей")}>
      <h2 className="text-xl font-semibold">{t("Отзывы родителей")}</h2>
      {!reviews.length && (
        <p className="my-4 text-muted-foreground">{t("Пока нет отзывов")}</p>
      )}
      {shown.map((review) => {
        const reply = replies.find((row) => row.parentId === review.parentId);
        return (
          <article key={review.id} className="my-4 rounded-xl bg-card p-5">
            <h3 className="font-semibold">
              {review.author || t("Родитель Synyp")} · {review.stars} / 5
            </h3>
            <time
              className="text-xs text-muted-foreground"
              dateTime={review.decidedAt?.toISOString()}
            >
              {review.decidedAt?.toLocaleDateString(
                locale === "kk" ? "kk-KZ" : "ru-RU",
              )}
            </time>
            <p className="mt-3 whitespace-pre-wrap break-words">
              {review.body}
            </p>
            {flag(review.id)}
            {reply && (
              <blockquote className="mt-4 border-l-2 border-primary pl-4">
                <strong>{t("Ответ преподавателя")}</strong>
                <p className="whitespace-pre-wrap break-words">{reply.body}</p>
                {flag(reply.id)}
              </blockquote>
            )}
          </article>
        );
      })}
      <nav className="flex gap-4" aria-label={t("Страницы публичных отзывов")}>
        {page > 1 && (
          <Link href={lp("/teachers/" + slug + "?reviewsPage=" + (page - 1))}>
            {t("Предыдущие отзывы")}
          </Link>
        )}
        {reviews.length > 20 && (
          <Link href={lp("/teachers/" + slug + "?reviewsPage=" + (page + 1))}>
            {t("Следующие отзывы")}
          </Link>
        )}
      </nav>
    </section>
  );
}
