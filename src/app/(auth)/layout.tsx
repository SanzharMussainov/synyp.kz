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
        className="mb-8 inline-block text-2xl font-bold text-primary"
      >
        {appConfig.brandName}
      </Link>
      <div className="rounded-2xl border bg-white p-6 sm:p-8">{children}</div>
      <p className="mt-5 text-sm text-muted-foreground">
        Локальная разработка. Используйте только синтетические данные.
      </p>
    </main>
  );
}
