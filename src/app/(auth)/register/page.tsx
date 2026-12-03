import { AuthForm } from "@/components/auth-form";
import type { Metadata } from "next";
import { getI18n } from "@/i18n/server";
// Служебная страница: заголовок вкладки, но не для поиска (robots.ts её закрывает).
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("Регистрация"), robots: { index: false, follow: false } };
}
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ role?: string | string[] }>;
}) {
  const { role } = await searchParams;
  return (
    <AuthForm
      mode="register"
      initialRole={role === "teacher" ? "TEACHER" : "PARENT"}
    />
  );
}
