import type { adminStats } from "@/modules/admin/stats";
import { getI18n } from "@/i18n/server";
import { msg } from "@/i18n/core";
import { dateText } from "@/modules/catalog/presentation";

type Stats = Awaited<ReturnType<typeof adminStats>>;
const periodNames = {
  today: msg("Сегодня"),
  week: msg("7 дней"),
  month: msg("30 дней"),
};
const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)} %` : "—";

/** Статистика для владельца: регистрации, заявки, одобрения, предметы и города. */
export async function AdminStats({ data }: { data: Stats }) {
  const { t, locale } = await getI18n();
  return (
    <>
      <h2 className="text-2xl">{t("Статистика")}</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(
          "Считается по данным сайта, без сторонних счётчиков; дни — по времени Алматы. Сравнивайте дни с датами рекламы, чтобы понять, что работает.",
        )}
      </p>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {(["today", "week", "month"] as const).map((key) => {
          const p = data.periods[key]!;
          return (
            <section
              key={key}
              aria-label={t(periodNames[key])}
              className="rounded-2xl bg-card p-5 shadow-soft"
            >
              <h3 className="text-lg font-black">{t(periodNames[key])}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt>{t("Родители")}</dt>
                <dd className="text-right font-bold">{p.parents}</dd>
                <dt>{t("Преподаватели")}</dt>
                <dd className="text-right font-bold">{p.teachers}</dd>
                <dt>{t("Заявки")}</dt>
                <dd className="text-right font-bold">{p.applications}</dd>
                <dt>{t("— без регистрации")}</dt>
                <dd className="text-right">{p.guests}</dd>
                <dt>{t("Одобрения")}</dt>
                <dd className="text-right font-bold">{p.approvals}</dd>
                <dt>{t("Из этих заявок одобрено")}</dt>
                <dd className="text-right">
                  {p.approvedOfSent} ({share(p.approvedOfSent, p.applications)})
                </dd>
                <dt>{t("Новые группы")}</dt>
                <dd className="text-right">{p.groups}</dd>
              </dl>
            </section>
          );
        })}
      </div>
      <section className="mt-8">
        <h3 className="text-xl font-black">{t("Всего")}</h3>
        <p className="mt-2 text-sm">
          {t(
            "Родителей: {parents} · Преподавателей: {teachers} · Групп в каталоге: {groups} · Заявок: {applications} (ждут ответа: {pending}) · Учеников сейчас: {students}",
            data.totals,
          )}
        </p>
      </section>
      <section className="mt-8">
        <h3 className="text-xl font-black">{t("По дням (14 дней)")}</h3>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-card shadow-soft">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-muted text-left">
              <tr>
                <th className="p-3">{t("День")}</th>
                <th className="p-3 text-right">{t("Родители")}</th>
                <th className="p-3 text-right">{t("Преподаватели")}</th>
                <th className="p-3 text-right">{t("Заявки")}</th>
                <th className="p-3 text-right">{t("Без регистрации")}</th>
                <th className="p-3 text-right">{t("Одобрения")}</th>
              </tr>
            </thead>
            <tbody>
              {data.daily.map((d) => (
                <tr key={d.day} className="border-t">
                  <td className="p-3">{dateText(new Date(d.day), locale)}</td>
                  <td className="p-3 text-right">{d.parents}</td>
                  <td className="p-3 text-right">{d.teachers}</td>
                  <td className="p-3 text-right">{d.applications}</td>
                  <td className="p-3 text-right">{d.guests}</td>
                  <td className="p-3 text-right">{d.approvals}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {(
          [
            [msg("Предметы за 30 дней"), data.subjects],
            [msg("Города за 30 дней"), data.cities],
          ] as const
        ).map(([title, rows]) => (
          <section key={title}>
            <h3 className="text-xl font-black">{t(title)}</h3>
            {rows.length ? (
              <table className="mt-3 w-full rounded-2xl bg-card text-sm shadow-soft">
                <thead className="bg-muted text-left">
                  <tr>
                    <th className="p-3">{t("Название")}</th>
                    <th className="p-3 text-right">{t("Заявки")}</th>
                    <th className="p-3 text-right">{t("Одобрения")}</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Названия предметов и городов (и «Онлайн») — из справочников. */}
                  {rows.map((r) => (
                    <tr key={r.name} className="border-t">
                      <td className="p-3">{t(r.name)}</td>
                      <td className="p-3 text-right">{r.applications}</td>
                      <td className="p-3 text-right">{r.approvals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                {t("Заявок за 30 дней пока нет.")}
              </p>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
