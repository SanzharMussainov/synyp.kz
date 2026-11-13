import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ru } from "@/i18n/ru";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-xl px-6 py-24">
      <p className="inline-block rounded-full bg-peach px-4 py-1 font-black text-peach-ink">
        404
      </p>
      <h1 className="mt-4 text-4xl font-black">{ru.notFoundTitle}</h1>
      <p className="mt-4 text-muted-foreground">{ru.notFoundText}</p>
      <Button asChild className="mt-8">
        <Link href="/">{ru.home}</Link>
      </Button>
    </main>
  );
}
