import Link from "next/link";
import type { Metadata } from "next";
import { applicationPageUser } from "@/modules/applications/page-user";
export const metadata: Metadata = {
  title: "Кабинет родителя",
  robots: { index: false, follow: false },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await applicationPageUser("PARENT");
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <nav aria-label="Кабинет родителя" className="cabinet-nav">
        <Link href="/parent">Мои заявки и занятия</Link>
        <Link href="/groups">Найти занятия</Link>
        <Link href="/parent/reviews">Отзывы и фотографии</Link>
        <Link href="/account">Личные данные</Link>
      </nav>
      {children}
    </div>
  );
}
