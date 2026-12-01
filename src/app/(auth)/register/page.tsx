import { AuthForm } from "@/components/auth-form";
import type { Metadata } from "next";
// Служебная страница: заголовок вкладки, но не для поиска (robots.ts её закрывает).
export const metadata: Metadata = {
  title: "Регистрация",
  robots: { index: false, follow: false },
};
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
