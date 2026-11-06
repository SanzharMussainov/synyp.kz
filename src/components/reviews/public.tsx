import { db } from "@/lib/db";
import { headers } from "next/headers";
import Link from "next/link";
import { currentUser } from "@/modules/auth/service";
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
  const flag = (id: string) =>
    actor &&
    actor.role !== "ADMIN" && (
      <details className="mt-3 text-sm">
        <summary>Пожаловаться</summary>
        <ContributionForm id={id} action="complain" label="Подать жалобу">
          <Reason />
        </ContributionForm>
      </details>
    );
  return (
    <section className="mt-8" aria-label="Отзывы родителей">
      <h2 className="text-xl font-semibold">Отзывы родителей</h2>
      {!reviews.length && (
        <p className="my-4 text-muted-foreground">Пока нет отзывов</p>
      )}
      {shown.map((review) => {
        const reply = replies.find((row) => row.parentId === review.parentId);
        return (
          <article key={review.id} className="my-4 rounded-xl bg-white p-5">
            <h3 className="font-semibold">
              {review.author || "Родитель Synyp"} · {review.stars} / 5
            </h3>
            <time
              className="text-xs text-muted-foreground"
              dateTime={review.decidedAt?.toISOString()}
            >
              {review.decidedAt?.toLocaleDateString("ru-RU")}
            </time>
            <p className="mt-3 whitespace-pre-wrap break-words">
              {review.body}
            </p>
            {flag(review.id)}
            {reply && (
              <blockquote className="mt-4 border-l-2 border-primary pl-4">
                <strong>Ответ преподавателя</strong>
                <p className="whitespace-pre-wrap break-words">{reply.body}</p>
                {flag(reply.id)}
              </blockquote>
            )}
          </article>
        );
      })}
      <nav className="flex gap-4" aria-label="Страницы публичных отзывов">
        {page > 1 && (
          <Link href={"/teachers/" + slug + "?reviewsPage=" + (page - 1)}>
            Предыдущие отзывы
          </Link>
        )}
        {reviews.length > 20 && (
          <Link href={"/teachers/" + slug + "?reviewsPage=" + (page + 1)}>
            Следующие отзывы
          </Link>
        )}
      </nav>
    </section>
  );
}
