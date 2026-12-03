import Link from "next/link";
import { getI18n } from "@/i18n/server";
export default async function Forbidden() {
  const { t, lp } = await getI18n();
  return (
    <main id="main" className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-bold">{t("Доступ запрещён")}</h1>
      <p className="my-5">
        {t(
          "Этот раздел относится к другой роли: родителя, преподавателя или администратора. У аккаунта одна роль, сменить её нельзя. Проверьте в меню аккаунта, под кем вы вошли.",
        )}
      </p>
      <p className="flex flex-wrap gap-5">
        <Link href={lp("/account")} className="text-primary-ink underline">
          {t("В профиль")}
        </Link>
        <Link href={lp("/help")} className="text-primary-ink underline">
          {t("Помощь")}
        </Link>
      </p>
    </main>
  );
}
