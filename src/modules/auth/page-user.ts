import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "./service";
export async function pageUser() {
  const user = await currentUser(await headers());
  if (!user) redirect("/login");
  return user;
}
