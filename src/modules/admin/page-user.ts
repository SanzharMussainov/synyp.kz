import { headers } from "next/headers";
import { verifiedAdminSession } from "@/modules/auth/mfa";
import { redirect, forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
import { getLocale } from "@/i18n/server";
import { withLocale } from "@/i18n/paths";
export async function adminPageUser() {
  const user = await pageUser();
  if (user.role !== "ADMIN") forbidden();
  // Подтверждение второго фактора — на том же языке, что и страница.
  if (!(await verifiedAdminSession(await headers())))
    redirect(withLocale("/account/mfa", await getLocale()));
  return user;
}
