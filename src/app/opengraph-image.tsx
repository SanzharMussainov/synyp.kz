import { ImageResponse } from "next/og";
import { OgCard, ogSize } from "@/components/brand/og-card";

// Превью ссылки на сайт целиком (главная и страницы без своей картинки).
export const alt = "synyp.kz — групповые занятия в Казахстане";
export const size = ogSize;
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    <OgCard
      chip="Онлайн и в городах Казахстана"
      title="Групповые занятия рядом: школьные предметы, языки, экзамены и навыки"
      lines={[
        "Сравните расписание, цены и преподавателей",
        "Запись — в два шага",
      ]}
      footer="synyp.kz"
    />,
    size,
  );
}
