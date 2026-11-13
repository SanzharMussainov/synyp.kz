import { headers } from "next/headers";
import Link from "next/link";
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
  const dot = appConfig.brandName.lastIndexOf(".");
  const brand =
    dot > 0 ? appConfig.brandName.slice(0, dot) : appConfig.brandName;
  const zone = dot > 0 ? appConfig.brandName.slice(dot) : "";
  return (
    <header className="relative z-30">
      <div className="relative mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-4 sm:gap-3 sm:px-8 sm:py-5">
        <Link
          href="/"
          aria-label={`${appConfig.brandName} — главная`}
          className="flex shrink-0 items-center gap-2.5 text-xl font-black sm:text-[22px]"
        >
          <span
            aria-hidden
            className="grid size-9 place-items-center rounded-full bg-peach sm:size-[38px]"
          >
            <span className="size-[18px] rounded-full bg-primary" />
          </span>
          <span>
            {brand}
            <span className="text-primary">{zone}</span>
          </span>
        </Link>
        <nav
          aria-label="Главное меню"
          className="hidden items-center gap-1 rounded-full bg-card p-1.5 text-sm font-bold shadow-soft xl:flex"
        >
          {links.map(([href, label], index) => (
            <Link
              key={label}
              href={href!}
              className={
                user && index === links.length - 1
                  ? "rounded-full bg-primary px-4 py-2 font-bold text-primary-foreground hover:bg-primary-hover"
                  : "rounded-full px-4 py-2 text-foreground hover:bg-muted"
              }
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <MobileNavigation links={links} anonymous={!user} />
          {user ? (
            <AccountMenu
              name={user.name}
              role={user.role}
              avatarId={avatar?.id ?? null}
            />
          ) : (
            <div className="flex gap-1 rounded-full bg-card p-1 text-xs font-bold shadow-soft sm:p-1.5 sm:text-sm">
              <Link
                className="rounded-full bg-muted px-3 py-2 text-foreground hover:bg-border sm:px-4"
                href="/login"
              >
                Войти
              </Link>
              <Link
                className="hidden rounded-full bg-primary px-3 py-2 text-primary-foreground hover:bg-primary-hover min-[420px]:block sm:px-4"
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
