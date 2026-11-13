import { headers } from "next/headers";
import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import { adminPageUser } from "@/modules/admin/page-user";
import Image from "next/image";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/modules/auth/service";
import { eligibleEnrollments } from "@/modules/reviews/eligibility";
import { reasons, states, kinds } from "@/modules/reviews/presentation";
import { ContributionForm as Form } from "./form";
import type {
  Role,
  ContributionStatus,
  ContributionKind,
} from "@/generated/prisma/client";

export function Reason() {
  return (
    <label>
      Причина
      <select name="reason">
        {reasons.map((reason) => (
          <option key={reason}>{reason}</option>
        ))}
      </select>
    </label>
  );
}
export async function Contributions({
  role,
  query = {},
}: {
  role: Role;
  query?: Record<string, string | string[] | undefined>;
}) {
  if (role === "ADMIN") await adminPageUser();
  else if ((await pageUser()).role !== role) forbidden();
  const actor = await requireUser(await headers(), [role]);
  const admin = role === "ADMIN",
    teacher = role === "TEACHER";
  const page = Math.floor(
    Math.max(1, Math.min(10000, Number(query.page) || 1)),
  );
  const status =
    typeof query.status === "string" && Object.hasOwn(states, query.status)
      ? (query.status as ContributionStatus)
      : undefined;
  const kind =
    typeof query.kind === "string" && Object.hasOwn(kinds, query.kind)
      ? (query.kind as ContributionKind)
      : undefined;
  const scope = admin
    ? {}
    : teacher
      ? {
          teacherId: actor.id,
          OR: [
            { kind: { in: ["AVATAR", "REPLY"] as ContributionKind[] } },
            { kind: "REVIEW" as const, status: "APPROVED" as const },
          ],
        }
      : { parentId: actor.id, kind: "REVIEW" as const };
  const rows = await db.teacherContribution.findMany({
    where: { ...scope, ...(admin ? { status, kind } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * 30,
    take: 31,
  });
  const shown = rows.slice(0, 30);
  const profiles = admin
    ? await db.teacherProfile.findMany({
        where: { userId: { in: shown.map((row) => row.teacherId) } },
        select: { userId: true, displayName: true },
      })
    : [];
  const enrollments =
    role === "PARENT" ? await eligibleEnrollments(actor.id) : [];
  const choices = Array.from(
    new Map(
      enrollments.toReversed().map((row) => [row.teacherId, row]),
    ).values(),
  );
  const complaints = admin
    ? await db.contributionComplaint.findMany({
        where: { resolvedAt: null },
        orderBy: { createdAt: "asc" },
        take: 100,
      })
    : [];
  const reviewDrafts =
    role === "PARENT"
      ? await db.teacherContribution.findMany({
          where: { parentId: actor.id, kind: "REVIEW" },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          distinct: ["teacherId"],
        })
      : [];
  const replyDrafts = teacher
    ? await db.teacherContribution.findMany({
        where: {
          teacherId: actor.id,
          kind: "REPLY",
          parentId: {
            in: shown.flatMap((row) =>
              row.kind === "REVIEW" && row.parentId ? [row.parentId] : [],
            ),
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        distinct: ["parentId"],
      })
    : [];
  const reported = await db.teacherContribution.findMany({
    where: { id: { in: complaints.map((row) => row.contributionId) } },
  });
  const concerns = admin
    ? await db.lessonConcern.findMany({
        where: { resolvedAt: null },
        take: 100,
        orderBy: { createdAt: "asc" },
      })
    : [];
  const avatar = teacher
    ? await db.teacherContribution.findFirst({
        where: {
          teacherId: actor.id,
          kind: "AVATAR",
          status: { in: ["PENDING", "APPROVED"] },
        },
        orderBy: { createdAt: "desc" },
      })
    : null;
  const pager = (value: number) =>
    "?" +
    new URLSearchParams({
      page: String(value),
      ...(status ? { status } : {}),
      ...(kind ? { kind } : {}),
    }).toString();
  return (
    <main id="main" className="min-w-0">
      <h1 className="text-3xl font-bold">
        {teacher
          ? "Фотография и отзывы"
          : admin
            ? "Модерация фотографий и отзывов"
            : "Отзывы о преподавателях"}
      </h1>
      <p className="my-4 text-sm text-muted-foreground">
        Публикация и изменения проходят проверку. Отрицательная оценка сама по
        себе допустима.
      </p>
      {teacher && (
        <>
          <Form action="upload" label="Отправить фото на проверку" />
          {avatar && (
            <Form action="remove" id={avatar.id} label="Удалить фотографию" />
          )}
        </>
      )}
      {admin && (
        <form className="my-6 flex flex-wrap items-end gap-3">
          <label>
            Тип
            <select
              name="kind"
              defaultValue={kind || ""}
              className="ml-2 border p-2"
            >
              <option value="">Все</option>
              {Object.entries(kinds).map(([value, text]) => (
                <option value={value} key={value}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <label>
            Статус
            <select
              name="status"
              defaultValue={status || ""}
              className="ml-2 border p-2"
            >
              <option value="">Все</option>
              {Object.entries(states).map(([value, text]) => (
                <option value={value} key={value}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <button className="rounded-full bg-muted px-4 py-2 text-sm font-bold hover:bg-border">
            Показать
          </button>
        </form>
      )}
      {role === "PARENT" && !choices.length && (
        <p>Оставить отзыв можно после подтверждённого зачисления.</p>
      )}
      {choices.map((enrollment) => {
        const previous = reviewDrafts.find(
          (row) => row.teacherId === enrollment.teacherId,
        );
        return (
          <section key={enrollment.id} className="mt-8">
            <h2 className="text-xl font-semibold">{enrollment.name}</h2>
            {enrollment.opens > new Date() ? (
              <p>
                Отзыв доступен с {enrollment.opens.toLocaleDateString("ru-RU")}
              </p>
            ) : (
              <Form
                key={previous?.id || enrollment.id}
                action="review"
                label={previous ? "Отправить редакцию" : "Отправить отзыв"}
              >
                <input
                  type="hidden"
                  name="enrollmentId"
                  value={enrollment.id}
                />
                <label>
                  Оценка
                  <select name="stars" defaultValue={previous?.stars || 5}>
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Публичное имя (по желанию)
                  <input
                    name="author"
                    maxLength={50}
                    defaultValue={previous?.author || ""}
                  />
                </label>
                <label>
                  Текст отзыва
                  <textarea
                    name="text"
                    minLength={20}
                    maxLength={1500}
                    required
                    defaultValue={previous?.body || ""}
                  />
                </label>
                <label>
                  <input type="checkbox" required name="lessonConfirmed" />
                  Хотя бы одно занятие состоялось
                </label>
                <p className="text-sm text-muted-foreground">
                  Одному преподавателю соответствует одна оценка. Редактирование
                  заменит её после проверки.
                </p>
              </Form>
            )}
            <details className="my-3">
              <summary>Занятие не состоялось</summary>
              <Form
                action="lesson-concern"
                id={enrollment.id}
                label="Сообщить администратору"
              >
                <p>
                  Администратор рассмотрит сообщение о несостоявшемся занятии.
                  Оценка преподавателю не выставляется.
                </p>
              </Form>
            </details>
          </section>
        );
      })}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {shown.map((row) => (
          <article
            key={row.id}
            data-contribution-id={row.id}
            className="min-w-0 rounded-2xl bg-card shadow-soft p-5"
          >
            <h2 className="font-semibold">
              {kinds[row.kind]} · {states[row.status]}
            </h2>
            {admin && (
              <p className="mt-2 text-sm">
                {
                  profiles.find((profile) => profile.userId === row.teacherId)
                    ?.displayName
                }
              </p>
            )}
            {row.kind === "REVIEW" && (
              <p className="mt-2 text-sm">{row.author || "Родитель Synyp"}</p>
            )}
            <p className="my-2 text-xs text-muted-foreground">
              {row.createdAt.toLocaleDateString("ru-RU")}
            </p>
            {row.kind === "AVATAR" &&
              ["APPROVED", "PENDING"].includes(row.status) && (
                <Image
                  unoptimized
                  src={"/api/avatars/" + row.id}
                  alt="Фотография преподавателя"
                  width={96}
                  height={96}
                  className="rounded-full"
                />
              )}
            {row.stars && <p>{row.stars} / 5</p>}
            <p className="whitespace-pre-wrap break-words">{row.body}</p>
            {row.reason && (
              <p className="mt-3 text-sm">Причина решения — {row.reason}</p>
            )}
            {admin && row.status === "PENDING" && (
              <>
                <Form action="approve" id={row.id} label="Одобрить" />
                <Form action="reject" id={row.id} label="Отклонить">
                  <Reason />
                </Form>
              </>
            )}
            {admin && row.status === "APPROVED" && (
              <Form action="hide" id={row.id} label="Скрыть">
                <Reason />
              </Form>
            )}
            {teacher && row.kind === "REVIEW" && (
              <Form action="reply" id={row.id} label="Отправить ответ">
                <label>
                  Ответ преподавателя
                  <textarea
                    name="text"
                    required
                    maxLength={1500}
                    defaultValue={
                      replyDrafts.find(
                        (reply) =>
                          reply.kind === "REPLY" &&
                          reply.parentId === row.parentId,
                      )?.body || ""
                    }
                  />
                </label>
              </Form>
            )}
          </article>
        ))}
      </div>
      <nav className="my-6 flex gap-5" aria-label="Страницы отзывов">
        {page > 1 && <Link href={pager(page - 1)}>Назад</Link>}
        {rows.length > 30 && <Link href={pager(page + 1)}>Далее</Link>}
      </nav>
      {complaints.map((complaint) => (
        <section key={complaint.id} className="my-4 rounded-xl border p-5">
          <h2 className="font-semibold">Жалоба — {complaint.reason}</h2>
          <p className="break-words">
            {reported.find((row) => row.id === complaint.contributionId)?.body}
          </p>
          <Form
            action="hide"
            id={complaint.contributionId}
            label="Скрыть публикацию"
          >
            <Reason />
          </Form>
          <Form
            action="resolve"
            id={complaint.id}
            label="Завершить рассмотрение"
          />
        </section>
      ))}
      {concerns.map((concern) => (
        <section key={concern.id} className="my-4 rounded-xl border p-5">
          <h2>Сообщение о несостоявшемся занятии</h2>
          <p>Зачисление — {concern.enrollmentId}</p>
          <Form
            action="resolve-lesson-concern"
            id={concern.id}
            label="Завершить рассмотрение занятия"
          />
        </section>
      ))}
    </main>
  );
}
