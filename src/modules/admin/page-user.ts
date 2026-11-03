import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
export async function adminPageUser() {
  const user = await pageUser();
  if (user.role !== "ADMIN") forbidden();
  return user;
}
