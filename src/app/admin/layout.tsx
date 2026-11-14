import Link from "next/link";
import { adminPageUser } from "@/modules/admin/page-user";
export const metadata = {
  title: "Администрирование",
  robots: { index: false, follow: false },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await adminPageUser();
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <nav className="cabinet-nav" aria-label="Администрирование">
        {[
          ["groups", "Группы"],
          ["profiles", "Профили"],
          ["taxonomy", "Справочники"],
          ["users", "Пользователи"],
          ["deletions", "Удаление"],
          ["audit", "Аудит"],
        ].map(([v, n]) => (
          <Link key={v} href={`/admin?section=${v}`}>
            {n}
          </Link>
        ))}
        <Link href="/admin/reviews">Отзывы и фотографии</Link>
        <Link href="/account">Мой профиль</Link>
        <Link href="/admin/finance">Финансы</Link>
      </nav>
      <aside
        aria-label="Конфиденциальность"
        className="mb-6 rounded-2xl bg-sun p-4 text-sm text-sun-ink"
      >
        Административные данные конфиденциальны. Сессия подтверждена вторым
        фактором.
      </aside>
      {children}
    </div>
  );
}
