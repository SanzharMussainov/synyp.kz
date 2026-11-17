import { AuthForm } from "@/components/auth-form";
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
