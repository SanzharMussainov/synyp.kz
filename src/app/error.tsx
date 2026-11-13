"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">Не удалось загрузить страницу</h1>
      <p className="my-4">Попробуйте ещё раз немного позже.</p>
      <button
        onClick={reset}
        className="rounded-full bg-primary px-5 py-3 font-bold text-primary-foreground hover:bg-primary-hover"
      >
        Повторить
      </button>
    </main>
  );
}
