import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
export async function teachingPageUser() {
  const user = await pageUser();
  if (user.role !== "TEACHER") forbidden();
  return user;
}
