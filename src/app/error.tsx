"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">Не удалось загрузить страницу</h1>
      <p className="my-4">Попробуйте ещё раз немного позже.</p>
      <button
        onClick={reset}
        className="rounded-lg bg-primary px-4 py-3 text-white"
      >
        Повторить
      </button>
    </main>
  );
}
