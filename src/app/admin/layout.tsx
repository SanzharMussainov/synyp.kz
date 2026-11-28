import { CabinetNav } from "@/components/navigation/cabinet-nav";
import { cabinetTabs } from "@/components/navigation/links";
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
      <CabinetNav label="Администрирование" tabs={cabinetTabs.ADMIN} />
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
