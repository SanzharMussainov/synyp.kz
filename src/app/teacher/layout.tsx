import Link from "next/link";
import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import type { Metadata } from "next";
import { TeachingNotifications } from "@/components/teaching/notifications";
export const metadata: Metadata = {
  title: "Кабинет преподавателя",
  robots: { index: false, follow: false },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await pageUser();
  if (user.role !== "TEACHER") forbidden();
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <nav
        className="mb-8 flex flex-wrap gap-5 border-b pb-5 text-sm text-primary"
        aria-label="Кабинет преподавателя"
      >
        <Link href="/teacher">Мои группы</Link>
        <Link href="/teacher/applications">Заявки и участники</Link>
        <Link href="/teacher/finance">Мои платежи Synyp</Link>
        <Link href="/teacher/groups/new">Создать группу</Link>
        <Link href="/teacher/reviews">Отзывы и фотографии</Link>
        <Link href="/account">Личные данные</Link>
        <Link href="/groups">Публичный каталог</Link>
      </nav>
      {!user.phone && (
        <p className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          Для публикации группы добавьте свой контактный телефон.{" "}
          <Link className="font-semibold underline" href="/account">
            Заполнить личные данные
          </Link>
        </p>
      )}
      <TeachingNotifications>{children}</TeachingNotifications>
    </div>
  );
}
