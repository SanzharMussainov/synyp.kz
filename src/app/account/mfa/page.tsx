import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import { MfaForm } from "@/components/mfa-form";
import { getI18n } from "@/i18n/server";
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("Подтверждение администратора"),
    robots: { index: false, follow: false },
  };
}
export default async function Page() {
  if ((await pageUser()).role !== "ADMIN") forbidden();
  const { t } = await getI18n();
  return (
    <main id="main" className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-bold">
        {t("Подтверждение администратора")}
      </h1>
      <MfaForm />
    </main>
  );
}
