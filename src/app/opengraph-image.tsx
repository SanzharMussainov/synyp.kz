import { ImageResponse } from "next/og";
import { OgCard, ogSize } from "@/components/brand/og-card";
import { cachedPng, pngResponse } from "@/components/brand/og-cache";
import { getI18n } from "@/i18n/server";

// Превью ссылки на сайт целиком (главная и страницы без своей картинки). На языке
// адреса: /kk/opengraph-image — по-казахски (src/modules/catalog/seo.ts).
export const dynamic = "force-dynamic";
// Подпись файловой картинки видят только страницы без publicMetadata (закрытые от
// поиска), поэтому она одна, русская. i18n-ignore
export const alt = "synyp.kz — групповые занятия в Казахстане"; // i18n-ignore
export const size = ogSize;
export const contentType = "image/png";

export default async function Image() {
  const { t } = await getI18n();
  const card = {
    chip: t("Онлайн и в городах Казахстана"),
    title: t(
      "Групповые занятия рядом: школьные предметы, языки, экзамены и навыки",
    ),
    lines: [
      t("Сравните расписание, цены и преподавателей"),
      t("Запись — в два шага"),
    ],
    footer: "synyp.kz",
  };
  // Картинка своя у каждого языка; готовый PNG хранится в og-cache, чтобы не рисовать
  // его на каждый запрос.
  return pngResponse(
    await cachedPng(JSON.stringify(card), () =>
      new ImageResponse(<OgCard {...card} />, size).arrayBuffer(),
    ),
  );
}
