import Link from "next/link";
import { appConfig } from "@/lib/config";
import { getI18n } from "@/i18n/server";
export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t, lp } = await getI18n();
  return (
    <main id="main" className="mx-auto max-w-lg px-5 py-10">
      <Link
        href={lp("/")}
        className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-primary-hover hover:underline"
      >
        <span aria-hidden>←</span> {appConfig.brandName}
      </Link>
      <div className="rounded-[2rem] bg-card p-6 shadow-md sm:p-9">
        {children}
      </div>
      <div className="mt-5 space-y-2 text-sm text-muted-foreground">
        {/* Пометка для локальной разработки; на рабочем сайте её нет. */}
        {process.env.DEPLOYMENT_ENV !== "production" && (
          <p>
            {t(
              "Локальная разработка. Используйте только синтетические данные.",
            )}
          </p>
        )}
        <p>
          {t("Появилась ошибка?")}{" "}
          <Link
            href={lp("/help")}
            className="font-semibold text-primary-ink underline"
          >
            {t("Что делать")}
          </Link>
        </p>
      </div>
    </main>
  );
}
