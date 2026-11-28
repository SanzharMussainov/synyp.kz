import type { Metadata } from "next";
import { applicationPageUser } from "@/modules/applications/page-user";
import { CabinetNav } from "@/components/navigation/cabinet-nav";
import { cabinetTabs } from "@/components/navigation/links";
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
      <CabinetNav label="Кабинет родителя" tabs={cabinetTabs.PARENT} />
      {children}
    </div>
  );
}
