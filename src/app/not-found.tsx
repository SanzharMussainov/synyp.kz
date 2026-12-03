import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getI18n } from "@/i18n/server";

export default async function NotFound() {
  const { t, lp } = await getI18n();
  return (
    <main id="main" className="mx-auto max-w-xl px-6 py-24">
      <p className="inline-block rounded-full bg-peach px-4 py-1 font-black text-peach-ink">
        404
      </p>
      <h1 className="mt-4 text-4xl font-black">{t("Страница не найдена")}</h1>
      <p className="mt-4 text-muted-foreground">
        {t("Проверьте адрес или вернитесь на главную страницу.")}
      </p>
      <Button asChild className="mt-8">
        <Link href={lp("/")}>{t("На главную")}</Link>
      </Button>
    </main>
  );
}
