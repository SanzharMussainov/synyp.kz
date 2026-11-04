import { headers } from "next/headers";
import { verifiedAdminSession } from "@/modules/auth/mfa";
import { redirect, forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
export async function adminPageUser() {
  const user = await pageUser();
  if (user.role !== "ADMIN") forbidden();
  if (!(await verifiedAdminSession(await headers()))) redirect("/account/mfa");
  return user;
}
