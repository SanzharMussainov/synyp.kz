import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "./service";
import { safeReturnPath } from "@/lib/return-path";
import { getLocale } from "@/i18n/server";
import { withLocale } from "@/i18n/paths";
export async function pageUser() {
  const requestHeaders = await headers();
  const user = await currentUser(requestHeaders);
  if (!user) {
    const back = safeReturnPath(requestHeaders.get("x-synyp-path"));
    // Вход на том же языке; путь возврата уже содержит /kk, если он был.
    const login = withLocale("/login", await getLocale());
    redirect(back ? `${login}?next=${encodeURIComponent(back)}` : login);
  }
  return user;
}
