import { ImageResponse } from "next/og";
import { OgCard, ogSize } from "@/components/brand/og-card";
import { subjectStyle } from "@/components/ui/tone";
import { publicGroup } from "@/modules/catalog/service";
import {
  priceText,
  scheduleText,
  timezoneText,
} from "@/modules/catalog/presentation";
import { cachedPng, pngResponse } from "@/components/brand/og-cache";
import { getI18n } from "@/i18n/server";

// Превью ссылки на группу: преподаватель отправляет её в родительский чат, а WhatsApp
// показывает карточку с названием, временем, ценой и пробным занятием. На языке адреса:
// /kk/groups/<slug>/opengraph-image — по-казахски.
export const dynamic = "force-dynamic";
// Подпись файловой картинки; страница группы передаёт свою (название группы).
export const alt = "Групповые занятия на synyp.kz"; // i18n-ignore
export const size = ogSize;
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const g = await publicGroup((await params).slug);
  // Нет такой опубликованной группы — нечего рисовать.
  if (!g) return new Response(null, { status: 404 });
  const { t, locale } = await getI18n();
  const card = {
    tone: subjectStyle(`${g.subjectName} ${g.categoryName}`, g.subjectSlug)
      .tone,
    chip: `${t(g.subjectName)} · ${g.format === "ONLINE" ? t("Онлайн") : t(g.cityName ?? "")}`,
    title: g.title,
    lines: [
      `${scheduleText(g.schedule, locale)} · ${timezoneText(g.timezone, locale)}`,
      t("Преподаватель: {name}", { name: g.teacherName }),
    ],
    // Как на странице группы, с тиынами; в шрифте превью нет знака ₸.
    price: t("{price} тг / месяц", {
      price: priceText(g.monthlyPriceTiyn).replace(" ₸", ""),
    }),
    badge: g.trialLesson ? t("Первое занятие бесплатно") : undefined,
    footer:
      g.availableSeats > 0
        ? t("Свободно мест: {n} из {total}", {
            n: g.availableSeats,
            total: g.capacity,
          })
        : t("Мест пока нет"),
  };
  return pngResponse(
    await cachedPng(JSON.stringify(card), () =>
      new ImageResponse(<OgCard {...card} />, size).arrayBuffer(),
    ),
  );
}
