import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import { MfaForm } from "@/components/mfa-form";
export const metadata = {
  title: "Подтверждение администратора",
  robots: { index: false, follow: false },
};
export default async function Page() {
  if ((await pageUser()).role !== "ADMIN") forbidden();
  return (
    <main id="main" className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-bold">Подтверждение администратора</h1>
      <MfaForm />
    </main>
  );
}
