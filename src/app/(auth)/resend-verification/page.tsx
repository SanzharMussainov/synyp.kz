import { AuthForm } from "@/components/auth-form";
import type { Metadata } from "next";
// Служебная страница: заголовок вкладки, но не для поиска (robots.ts её закрывает).
export const metadata: Metadata = {
  title: "Письмо для подтверждения",
  robots: { index: false, follow: false },
};
export default function Page() {
  return <AuthForm mode="resend-verification" />;
}
