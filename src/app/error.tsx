"use client";
import Link from "next/link";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">Не удалось загрузить страницу</h1>
      <p className="my-4">
        Это сбой на стороне сайта. Нажмите «Повторить» или обновите страницу
        через несколько минут. Данные, которые вы уже сохранили, не пропали.
      </p>
      <p className="mb-5">
        Если ошибка остаётся,{" "}
        <Link href="/help" className="font-semibold text-primary-ink underline">
          посмотрите, что делать и куда написать
        </Link>
        .
      </p>
      <button
        onClick={reset}
        className="rounded-full bg-primary px-5 py-3 font-bold text-primary-foreground hover:bg-primary-hover"
      >
        Повторить
      </button>
    </main>
  );
}
