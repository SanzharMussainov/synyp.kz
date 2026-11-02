import { forbidden } from "next/navigation";
import { pageUser } from "@/modules/auth/page-user";
export async function applicationPageUser(role: "PARENT" | "TEACHER") {
  const user = await pageUser();
  if (user.role !== role) forbidden();
  return user;
}
