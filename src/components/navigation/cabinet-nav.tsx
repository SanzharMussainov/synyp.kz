"use client";
import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { splitLocale } from "@/i18n/paths";
import { isActiveTab, type CabinetTab } from "./links";

// Вкладки кабинета. Активная вкладка отмечена aria-current и цветом,
// чтобы было видно, в каком разделе находится пользователь.
// Подписи приходят готовыми (их переводит layout), адреса — без языка: /kk ссылка
// получает здесь. Активная вкладка сравнивается по адресу без /kk: в браузере он
// начинается с /kk, а на сервере после rewrite — нет, и разметка должна совпасть.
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
  const pathname = splitLocale(usePathname()).path;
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
  const { lp } = useI18n();
  return (
    <nav className="cabinet-nav" aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={lp(tab.href)}
          aria-current={tab.href === active ? "page" : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
