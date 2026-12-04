import type { Metadata } from "next";
import { CabinetNav } from "@/components/navigation/cabinet-nav";
import { cabinetTabs } from "@/components/navigation/links";
import { adminPageUser } from "@/modules/admin/page-user";
import { getI18n } from "@/i18n/server";
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("Администрирование"),
    robots: { index: false, follow: false },
  };
}
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await adminPageUser();
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      {/* Подписи вкладок переводятся здесь; адреса CabinetNav получает без языка. */}
      <CabinetNav
        label={t("Администрирование")}
        tabs={cabinetTabs.ADMIN.map((tab) => ({ ...tab, label: t(tab.label) }))}
      />
      <aside
        aria-label={t("Конфиденциальность")}
        className="mb-6 rounded-2xl bg-sun p-4 text-sm text-sun-ink"
      >
        {t(
          "Административные данные конфиденциальны. Сессия подтверждена вторым фактором.",
        )}
      </aside>
      {children}
    </div>
  );
}
