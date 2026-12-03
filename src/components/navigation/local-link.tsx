import Link from "next/link";
import type { ComponentProps } from "react";
import { getI18n } from "@/i18n/server";

/**
 * Внутренняя ссылка на языке страницы (lp) для разметки, объявленной вне компонента:
 * например, текстов юридических страниц. Только для серверных компонентов.
 */
export async function LocalLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const { lp } = await getI18n();
  return <Link href={lp(href)} {...props} />;
}
