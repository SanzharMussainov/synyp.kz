"use client";
import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { isActiveTab, type CabinetTab } from "./links";

// Вкладки кабинета. Активная вкладка отмечена aria-current и цветом,
// чтобы было видно, в каком разделе находится пользователь.
export function CabinetNav({
  label,
  tabs,
}: {
  label: string;
  tabs: CabinetTab[];
}) {
  return (
    <Suspense fallback={<Tabs label={label} tabs={tabs} />}>
      <ActiveTabs label={label} tabs={tabs} />
    </Suspense>
  );
}
function ActiveTabs({ label, tabs }: { label: string; tabs: CabinetTab[] }) {
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <Tabs
      label={label}
      tabs={tabs}
      active={tabs.find((tab) => isActiveTab(tab, pathname, search))?.href}
    />
  );
}
function Tabs({
  label,
  tabs,
  active,
}: {
  label: string;
  tabs: CabinetTab[];
  active?: string;
}) {
  return (
    <nav className="cabinet-nav" aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === active ? "page" : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
