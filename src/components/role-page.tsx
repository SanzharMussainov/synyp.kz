import Link from "next/link";
import { pageUser } from "@/modules/auth/page-user";
import type { Role } from "@/generated/prisma/client";
import { forbidden } from "next/navigation";
export async function RolePage({ role, title }: { role: Role; title: string }) {
  const user = await pageUser();
  if (user.role !== role) forbidden();
  return (
    <main id="main" className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="my-5">
        Доступ к вашей роли проверен на сервере. Функции кабинета появятся на
        следующих этапах.
      </p>
      {role === "ADMIN" && (
        <p className="mb-5">
          MFA ещё не реализована. Публичный production-запуск заблокирован.
        </p>
      )}
      <Link href="/account" className="text-primary-ink underline">
        Вернуться в профиль
      </Link>
    </main>
  );
}
