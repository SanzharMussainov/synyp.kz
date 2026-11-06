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
      <nav className="mb-8 flex flex-wrap gap-4 border-b pb-5">
        {[
          ["groups", "Группы"],
          ["profiles", "Профили"],
          ["taxonomy", "Справочники"],
          ["users", "Пользователи"],
          ["deletions", "Удаление"],
          ["audit", "Аудит"],
        ].map(([v, n]) => (
          <Link
            key={v}
            href={`/admin?section=${v}`}
            className="text-primary underline"
          >
            {n}
          </Link>
        ))}
        <Link href="/admin/reviews">Отзывы и фотографии</Link>
        <Link href="/account">Мой профиль</Link>
        <Link href="/admin/finance">Финансы</Link>
      </nav>
      <p className="mb-6 rounded-xl bg-amber-50 p-4 text-sm">
        Административные данные конфиденциальны. Сессия подтверждена вторым
        фактором.
      </p>
      {children}
    </div>
  );
}
