"use client";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  const { t, lp } = useI18n();
  // Ссылка стоит внутри фразы; порядок слов зависит от языка.
  const [beforeLink, afterLink] = t("Если ошибка остаётся, {link}.").split(
    "{link}",
  );
  return (
    <main id="main" className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">
        {t("Не удалось загрузить страницу")}
      </h1>
      <p className="my-4">
        {t(
          "Это сбой на стороне сайта. Нажмите «Повторить» или обновите страницу через несколько минут. Данные, которые вы уже сохранили, не пропали.",
        )}
      </p>
      <p className="mb-5">
        {beforeLink}
        <Link
          href={lp("/help")}
          className="font-semibold text-primary-ink underline"
        >
          {t("посмотрите, что делать и куда написать")}
        </Link>
        {afterLink}
      </p>
      <button
        onClick={reset}
        className="rounded-full bg-primary px-5 py-3 font-bold text-primary-foreground hover:bg-primary-hover"
      >
        {t("Повторить")}
      </button>
    </main>
  );
}
