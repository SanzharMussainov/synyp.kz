import Link from "next/link";
import { pageUser } from "@/modules/auth/page-user";
import type { Role } from "@/generated/prisma/client";
import { forbidden } from "next/navigation";
import { getI18n } from "@/i18n/server";
/** title — уже на языке страницы. */
export async function RolePage({ role, title }: { role: Role; title: string }) {
  const user = await pageUser();
  if (user.role !== role) forbidden();
  const { t, lp } = await getI18n();
  return (
    <main id="main" className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="my-5">
        {t(
          "Доступ к вашей роли проверен на сервере. Функции кабинета появятся на следующих этапах.",
        )}
      </p>
      {role === "ADMIN" && (
        <p className="mb-5">
          {t(
            "MFA ещё не реализована. Публичный production-запуск заблокирован.",
          )}
        </p>
      )}
      <Link href={lp("/account")} className="text-primary-ink underline">
        {t("Вернуться в профиль")}
      </Link>
    </main>
  );
}
