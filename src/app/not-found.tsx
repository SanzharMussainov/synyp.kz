import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ru } from "@/i18n/ru";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-xl px-6 py-24">
      <p className="text-primary">404</p>
      <h1 className="mt-3 text-3xl font-bold">{ru.notFoundTitle}</h1>
      <p className="mt-4 text-muted-foreground">{ru.notFoundText}</p>
      <Button asChild className="mt-8">
        <Link href="/">{ru.home}</Link>
      </Button>
    </main>
  );
}
