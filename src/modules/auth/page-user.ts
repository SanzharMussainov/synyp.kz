import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "./service";
import { safeReturnPath } from "@/lib/return-path";
export async function pageUser() {
  const requestHeaders = await headers();
  const user = await currentUser(requestHeaders);
  if (!user) {
    const back = safeReturnPath(requestHeaders.get("x-synyp-path"));
    redirect(back ? `/login?next=${encodeURIComponent(back)}` : "/login");
  }
  return user;
}
