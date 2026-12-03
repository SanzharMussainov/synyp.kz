"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

/**
 * «Поделиться группой»: ссылка в WhatsApp с готовым текстом, копирование ссылки и
 * системное меню телефона. Превью ссылки (название, время, цена) WhatsApp берёт из
 * картинки src/app/groups/[slug]/opengraph-image.tsx.
 */
export function ShareGroup({
  url,
  text,
  compact = false,
}: {
  url: string;
  /** Текст сообщения без ссылки; ссылка добавляется в конец. */
  text: string;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [message, setMessage] = useState("");
  const full = `${text}\n${url}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(full);
      setMessage(t("Текст со ссылкой скопирован — вставьте его в чат."));
    } catch {
      setMessage(
        t("Не удалось скопировать. Выделите ссылку вручную: {url}", { url }),
      );
    }
  }
  // Системное меню «Поделиться» есть не везде; без него кнопка копирует ссылку.
  async function native() {
    if (!("share" in navigator)) return copy();
    try {
      await navigator.share({ text, url });
    } catch {
      // Пользователь закрыл меню — ничего не делаем.
    }
  }
  return (
    <div className={compact ? "" : "mt-4"}>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(full)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("Поделиться в WhatsApp")}
          </a>
        </Button>
        <Button type="button" variant="outline" onClick={copy}>
          {t("Скопировать ссылку")}
        </Button>
        <Button type="button" variant="outline" onClick={native}>
          {t("Ещё…")}
        </Button>
      </div>
      <p role="status" className="mt-2 text-xs text-muted-foreground">
        {message}
      </p>
    </div>
  );
}
