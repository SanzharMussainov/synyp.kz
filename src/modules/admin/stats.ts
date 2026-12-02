import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { publicCte } from "@/modules/catalog/service";
import { publicText } from "@/modules/catalog/public-text";

// Statistics for the administrator (owner decision of 3 December 2026): registrations,
// applications and approvals by day, week and month, by city and by subject. Counted
// from the platform's own tables — no third-party counters, nothing leaves the
// database, no personal data in the result.
//
// Days are Almaty days (UTC+5 since 1 March 2024): the timestamp is taken in UTC and
// shifted by 5 hours, so the result does not depend on the session time zone or tzdata.
// Each table is read once for the last 31 days and grouped by day; the periods and the
// 14-day table are summed from those buckets.
const local = (column: string) =>
  `((${column} AT TIME ZONE 'UTC') + interval '5 hours')::date`;
const recent = (column: string) => `${column} >= now() - interval '31 days'`;

type Day = string;
export type DailyRow = {
  day: Day;
  parents: number;
  teachers: number;
  applications: number;
  guests: number;
  approvals: number;
};
export type PeriodStats = DailyRow & {
  /** Applications sent in the period that are approved by now. */
  approvedOfSent: number;
  groups: number;
};
export type Breakdown = {
  name: string;
  applications: number;
  approvals: number;
};

export async function adminStats() {
  return db.$transaction(
    async (tx) => {
      const today = (
        await tx.$queryRawUnsafe<{ today: Day }[]>(
          `SELECT to_char(${local("now()")}, 'YYYY-MM-DD') AS today`,
        )
      )[0]!.today;
      const users = await tx.$queryRawUnsafe<
        { day: Day; role: string; guest: boolean; n: number }[]
      >(`SELECT to_char(${local('"createdAt"')}, 'YYYY-MM-DD') AS day, "role", "guest", count(*)::int AS n
         FROM "User" WHERE ${recent('"createdAt"')} GROUP BY 1, 2, 3`);
      const applications = await tx.$queryRawUnsafe<
        { day: Day; guest: boolean; approved: boolean; n: number }[]
      >(`SELECT to_char(${local('a."createdAt"')}, 'YYYY-MM-DD') AS day,
           a."guestName" IS NOT NULL AS guest, e."id" IS NOT NULL AS approved, count(*)::int AS n
         FROM "Application" a LEFT JOIN "Enrollment" e ON e."applicationId" = a."id"
         WHERE ${recent('a."createdAt"')} GROUP BY 1, 2, 3`);
      const approvals = await tx.$queryRawUnsafe<{ day: Day; n: number }[]>(
        `SELECT to_char(${local('"startedAt"')}, 'YYYY-MM-DD') AS day, count(*)::int AS n
         FROM "Enrollment" WHERE ${recent('"startedAt"')} GROUP BY 1`,
      );
      const published = await tx.$queryRawUnsafe<{ day: Day; n: number }[]>(
        `SELECT to_char(${local('"publishedAt"')}, 'YYYY-MM-DD') AS day, count(*)::int AS n
         FROM "Group" WHERE "publishedAt" IS NOT NULL AND NOT "isDemo" AND ${recent('"publishedAt"')} GROUP BY 1`,
      );
      // Applications of the last 30 days by the subject and the city of the group
      // revision they were sent to; approvals are those of the same applications.
      const breakdown = (group: string) =>
        tx.$queryRawUnsafe<Breakdown[]>(`
          SELECT ${group} AS name, count(*)::int AS applications,
            count(e."id")::int AS approvals
          FROM "Application" a
          JOIN "GroupRevision" r ON r."id" = a."revisionId"
          JOIN "Subject" s ON s."id" = r."subjectId"
          LEFT JOIN "City" c ON c."id" = r."cityId"
          LEFT JOIN "Enrollment" e ON e."applicationId" = a."id"
          WHERE ${local('a."createdAt"')} > ${local("now()")} - 30
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 15`);
      const subjects = await breakdown(`s."name"`);
      const cities = await breakdown(
        `CASE WHEN r."format" = 'ONLINE' THEN 'Онлайн' ELSE coalesce(c."name", '—') END`,
      );
      // «Групп в каталоге» — по тем же правилам видимости, что и сам каталог.
      const [totals] = await tx.$queryRaw<Record<string, number>[]>(
        Prisma.sql`${publicCte(true)} SELECT
          (SELECT count(*) FROM "User" WHERE "role" = 'PARENT' AND NOT "guest")::int AS parents,
          (SELECT count(*) FROM "User" WHERE "role" = 'TEACHER')::int AS teachers,
          (SELECT count(*) FROM public_groups)::int AS groups,
          (SELECT count(*) FROM "Application")::int AS applications,
          (SELECT count(*) FROM "Application" WHERE "status" = 'PENDING')::int AS pending,
          (SELECT count(*) FROM "Enrollment" WHERE "status" IN ('ACTIVE', 'CANCELLATION_REQUESTED'))::int AS students`,
      );

      // Day buckets → the last 14 days and the three periods.
      const days = (count: number) =>
        Array.from({ length: count }, (_, i) => {
          const d = new Date(`${today}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() - i);
          return d.toISOString().slice(0, 10);
        });
      const sum = (rows: { day: Day; n: number }[], set: Set<Day>) =>
        rows.reduce((s, r) => (set.has(r.day) ? s + r.n : s), 0);
      const row = (set: Set<Day>, day = ""): PeriodStats => ({
        day,
        parents: sum(
          users.filter((u) => u.role === "PARENT" && !u.guest),
          set,
        ),
        teachers: sum(
          users.filter((u) => u.role === "TEACHER"),
          set,
        ),
        applications: sum(applications, set),
        guests: sum(
          applications.filter((a) => a.guest),
          set,
        ),
        approvals: sum(approvals, set),
        approvedOfSent: sum(
          applications.filter((a) => a.approved),
          set,
        ),
        groups: sum(published, set),
      });
      return {
        kind: "stats" as const,
        periods: {
          today: row(new Set(days(1))),
          week: row(new Set(days(7))),
          month: row(new Set(days(30))),
        },
        daily: days(14).map((d) => row(new Set([d]), d)),
        subjects: subjects.map((r) => ({ ...r, name: publicText(r.name) })),
        cities: cities.map((r) => ({ ...r, name: publicText(r.name) })),
        totals: totals!,
      };
    },
    { isolationLevel: "RepeatableRead", timeout: 15000 },
  );
}
