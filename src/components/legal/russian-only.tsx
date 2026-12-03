import { getI18n } from "@/i18n/server";

/**
 * Пометка на юридических страницах в казахской версии: текст документа пока только
 * на русском (перевод — после проверки юристом, docs/STATUS.md).
 */
export async function RussianOnly() {
  const { t, locale } = await getI18n();
  if (locale !== "kk") return null;
  return (
    <p
      lang="kk"
      className="mt-4 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground"
    >
      {t(
        "Документ пока доступен только на русском языке. Казахская версия появится после проверки юристом.",
      )}
    </p>
  );
}
