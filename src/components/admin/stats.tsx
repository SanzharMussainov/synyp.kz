import type { adminStats } from "@/modules/admin/stats";

type Stats = Awaited<ReturnType<typeof adminStats>>;
const periodNames = { today: "Сегодня", week: "7 дней", month: "30 дней" };
const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)} %` : "—";

/** Статистика для владельца: регистрации, заявки, одобрения, предметы и города. */
export function AdminStats({ data }: { data: Stats }) {
  return (
    <>
      <h2 className="text-2xl">Статистика</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Считается по данным сайта, без сторонних счётчиков; дни — по времени
        Алматы. Сравнивайте дни с датами рекламы, чтобы понять, что работает.
      </p>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {(["today", "week", "month"] as const).map((key) => {
          const p = data.periods[key]!;
          return (
            <section
              key={key}
              aria-label={periodNames[key]}
              className="rounded-2xl bg-card p-5 shadow-soft"
            >
              <h3 className="text-lg font-black">{periodNames[key]}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt>Родители</dt>
                <dd className="text-right font-bold">{p.parents}</dd>
                <dt>Преподаватели</dt>
                <dd className="text-right font-bold">{p.teachers}</dd>
                <dt>Заявки</dt>
                <dd className="text-right font-bold">{p.applications}</dd>
                <dt>— без регистрации</dt>
                <dd className="text-right">{p.guests}</dd>
                <dt>Одобрения</dt>
                <dd className="text-right font-bold">{p.approvals}</dd>
                <dt>Из этих заявок одобрено</dt>
                <dd className="text-right">
                  {p.approvedOfSent} ({share(p.approvedOfSent, p.applications)})
                </dd>
                <dt>Новые группы</dt>
                <dd className="text-right">{p.groups}</dd>
              </dl>
            </section>
          );
        })}
      </div>
      <section className="mt-8">
        <h3 className="text-xl font-black">Всего</h3>
        <p className="mt-2 text-sm">
          Родителей: {data.totals.parents} · Преподавателей:{" "}
          {data.totals.teachers} · Групп в каталоге: {data.totals.groups} ·
          Заявок: {data.totals.applications} (ждут ответа: {data.totals.pending}
          ) · Учеников сейчас: {data.totals.students}
        </p>
      </section>
      <section className="mt-8">
        <h3 className="text-xl font-black">По дням (14 дней)</h3>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-card shadow-soft">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-muted text-left">
              <tr>
                <th className="p-3">День</th>
                <th className="p-3 text-right">Родители</th>
                <th className="p-3 text-right">Преподаватели</th>
                <th className="p-3 text-right">Заявки</th>
                <th className="p-3 text-right">Без регистрации</th>
                <th className="p-3 text-right">Одобрения</th>
              </tr>
            </thead>
            <tbody>
              {data.daily.map((d) => (
                <tr key={d.day} className="border-t">
                  <td className="p-3">{d.day}</td>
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
            ["Предметы за 30 дней", data.subjects],
            ["Города за 30 дней", data.cities],
          ] as const
        ).map(([title, rows]) => (
          <section key={title}>
            <h3 className="text-xl font-black">{title}</h3>
            {rows.length ? (
              <table className="mt-3 w-full rounded-2xl bg-card text-sm shadow-soft">
                <thead className="bg-muted text-left">
                  <tr>
                    <th className="p-3">Название</th>
                    <th className="p-3 text-right">Заявки</th>
                    <th className="p-3 text-right">Одобрения</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name} className="border-t">
                      <td className="p-3">{r.name}</td>
                      <td className="p-3 text-right">{r.applications}</td>
                      <td className="p-3 text-right">{r.approvals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                Заявок за 30 дней пока нет.
              </p>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
