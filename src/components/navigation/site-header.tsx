import { headers } from "next/headers";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { currentUser } from "@/modules/auth/service";
import { db } from "@/lib/db";
import { appConfig } from "@/lib/config";
import { AccountMenu } from "./account-menu";
import { navigationLinks } from "./links";
import { MobileNavigation } from "./mobile-navigation";
export async function SiteHeader() {
  const user = await currentUser(await headers());
  const avatar =
    user?.role === "TEACHER"
      ? await db.teacherContribution.findFirst({
          where: { teacherId: user.id, kind: "AVATAR", status: "APPROVED" },
          select: { id: true },
          orderBy: { createdAt: "desc" },
        })
      : null;
  const links = navigationLinks(user?.role);
  return (
    <header className="border-b bg-white">
      <div className="relative mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Link
          href="/"
          aria-label={`${appConfig.brandName} — главная`}
          className="flex shrink-0 items-center gap-2 text-xl font-bold"
        >
          <BookOpen className="text-primary" aria-hidden size={24} />
          {appConfig.brandName}
        </Link>
        <nav
          aria-label="Главное меню"
          className="hidden items-center gap-4 text-sm xl:flex"
        >
          {links.map(([href, label], index) => (
            <Link
              key={label}
              href={href!}
              className={
                user && index === links.length - 1
                  ? "rounded-xl bg-primary px-4 py-3 font-semibold text-white"
                  : "text-primary hover:underline"
              }
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <MobileNavigation links={links} anonymous={!user} />
          {user ? (
            <AccountMenu
              name={user.name}
              role={user.role}
              avatarId={avatar?.id ?? null}
            />
          ) : (
            <div className="flex gap-2 text-xs sm:text-sm">
              <Link className="rounded-lg border px-2 py-2" href="/login">
                Войти
              </Link>
              <Link
                className="rounded-lg bg-primary px-2 py-2 text-white"
                href="/register"
              >
                Регистрация
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
