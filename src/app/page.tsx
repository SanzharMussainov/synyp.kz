import {
  ArrowDown,
  ArrowUpRight,
  BookOpen,
  Check,
  Layers3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { appConfig } from "@/lib/config";
import { ru } from "@/i18n/ru";

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b py-6">
        <Link
          href="/"
          aria-label={`${appConfig.brandName} — ${ru.home}`}
          className="flex items-center gap-2 text-2xl font-bold tracking-tight"
        >
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-white">
            <BookOpen size={20} aria-hidden="true" />
          </span>
          {appConfig.brandName}
        </Link>
        <span className="text-sm text-muted-foreground">{ru.location}</span>
        <nav
          aria-label="Аккаунт"
          className="flex gap-4 text-sm text-primary underline"
        >
          <Link href="/login">Войти</Link>
          <Link href="/register">Регистрация</Link>
          <Link href="/account">Профиль</Link>
        </nav>
      </header>
      <main id="main">
        <section className="grid items-center gap-12 py-16 md:grid-cols-[1.2fr_1fr] md:py-24">
          <div>
            <p className="mb-6 inline-flex rounded-full border bg-white px-3 py-1.5 text-xs font-semibold text-primary">
              {ru.badge}
            </p>
            <h1 className="whitespace-pre-line text-4xl leading-[1.1] font-bold tracking-tight sm:text-5xl lg:text-6xl">
              {ru.title}
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground">
              {ru.intro}
            </p>
            <Button asChild size="lg" className="mt-8">
              <a href="#ready">
                {ru.action}
                <ArrowDown aria-hidden="true" />
              </a>
            </Button>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
              {ru.note}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-3xl border bg-white p-8 shadow-sm sm:p-10">
            <div
              aria-hidden="true"
              className="mb-12 flex h-36 items-center justify-center rounded-2xl bg-[#e6f4ef]"
            >
              <BookOpen className="size-20 text-primary" strokeWidth={1.25} />
              <ArrowUpRight className="ml-6 size-10 text-primary/60" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">
              {ru.statusTitle}
            </h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              {ru.statusText}
            </p>
            <div aria-hidden="true" className="mt-8 flex gap-2">
              <span className="h-1.5 w-12 rounded-full bg-primary" />
              <span className="h-1.5 w-6 rounded-full bg-muted" />
              <span className="h-1.5 w-6 rounded-full bg-muted" />
            </div>
          </div>
        </section>
        <section id="ready" className="scroll-mt-8 pb-16">
          <div className="mb-6 flex items-center gap-2">
            <Layers3 className="size-5 text-primary" aria-hidden="true" />
            <h2 className="text-xl font-semibold">{ru.ready}</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {ru.items.map((item) => (
              <article
                key={item.title}
                className="rounded-2xl border bg-white p-6"
              >
                <Check
                  className="mb-5 size-5 text-primary"
                  aria-hidden="true"
                />
                <h3 className="font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.text}
                </p>
              </article>
            ))}
          </div>
        </section>
      </main>
      <footer className="border-t py-6 text-sm text-muted-foreground">
        {appConfig.brandName} · {ru.footer}
      </footer>
    </div>
  );
}
