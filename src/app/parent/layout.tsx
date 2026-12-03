import type { Metadata } from "next";
import { applicationPageUser } from "@/modules/applications/page-user";
import { CabinetNav } from "@/components/navigation/cabinet-nav";
import { cabinetTabs } from "@/components/navigation/links";
import { getI18n } from "@/i18n/server";
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("Кабинет родителя"),
    robots: { index: false, follow: false },
  };
}
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await applicationPageUser("PARENT");
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      {/* Подписи вкладок переводятся здесь; адреса CabinetNav получает без языка. */}
      <CabinetNav
        label={t("Кабинет родителя")}
        tabs={cabinetTabs.PARENT.map((tab) => ({
          ...tab,
          label: t(tab.label),
        }))}
      />
      {children}
    </div>
  );
}
