import Link from "next/link";
import { forbidden } from "next/navigation";
import { headers } from "next/headers";
import { pageUser } from "@/modules/auth/page-user";
import type { Metadata } from "next";
import { TeachingNotifications } from "@/components/teaching/notifications";
import { CabinetNav } from "@/components/navigation/cabinet-nav";
import { cabinetTabs } from "@/components/navigation/links";
import { splitLocale } from "@/i18n/paths";
import { getI18n } from "@/i18n/server";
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
  const { lp } = await getI18n();
  // На главной кабинета телефон — первый из «Первых шагов»; здесь не повторяем.
  const path = (await headers()).get("x-synyp-path")?.split("?")[0] ?? "";
  const home = splitLocale(path).path === "/teacher";
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <CabinetNav label="Кабинет преподавателя" tabs={cabinetTabs.TEACHER} />
      {!user.phone && !home && (
        <aside
          aria-label="Контактный телефон"
          className="mb-6 rounded-xl border border-sun-line bg-sun p-4 text-sm text-sun-ink"
        >
          Для публикации группы добавьте свой контактный телефон.{" "}
          <Link className="font-semibold underline" href={lp("/account")}>
            Заполнить личные данные
          </Link>
        </aside>
      )}
      <TeachingNotifications>{children}</TeachingNotifications>
    </div>
  );
}
