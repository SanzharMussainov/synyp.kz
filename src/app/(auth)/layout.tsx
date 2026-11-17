import Link from "next/link";
import { appConfig } from "@/lib/config";
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main id="main" className="mx-auto max-w-lg px-5 py-10">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-primary-hover hover:underline"
      >
        <span aria-hidden>←</span> {appConfig.brandName}
      </Link>
      <div className="rounded-[2rem] bg-card p-6 shadow-md sm:p-9">
        {children}
      </div>
      <p className="mt-5 text-sm text-muted-foreground">
        Локальная разработка. Используйте только синтетические данные.
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Появилась ошибка?{" "}
        <Link href="/help" className="font-semibold text-primary-ink underline">
          Что делать
        </Link>
      </p>
    </main>
  );
}
