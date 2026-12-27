"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import { useI18n } from "@/i18n/client";
import { LANG_HINT } from "@/i18n/core";

/** label — подпись кнопки на языке страницы (её переводит сервер). */
export function ContributionForm({
  action,
  id,
  children,
  label,
}: {
  action: string;
  id?: string;
  children?: React.ReactNode;
  label: string;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const requestId = useRef<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState("");
  const [preview, setPreview] = useState<{
    stars: string;
    author: string;
    text: string;
  } | null>(null);
  const needsPreview = action === "review" || action === "reply";
  return (
    <form
      className="my-4 grid w-full max-w-xl gap-4 rounded-2xl bg-card shadow-soft p-5 [&_label]:grid [&_label]:gap-2 [&_input]:min-w-0 [&_input]:rounded-lg [&_input]:border [&_input]:p-2 [&_textarea]:min-h-28 [&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:p-3 [&_select]:rounded-lg [&_select]:border [&_select]:p-2"
      onChange={() => {
        setPreview(null);
        requestId.current = null;
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        if (needsPreview && !preview) {
          setPreview({
            stars: String(data.get("stars") || ""),
            author: String(data.get("author") || t("Родитель Synyp")),
            text: String(data.get("text") || ""),
          });
          return;
        }
        setBusy(true);
        requestId.current ??= crypto.randomUUID();
        data.set("requestId", requestId.current);
        try {
          const response = await fetch("/api/contributions", {
            method: "POST",
            // Язык страницы: сообщение ответа придёт на нём.
            headers: { [LANG_HINT]: locale },
            body: data,
          });
          const result = await response.json();
          setMessage(result.message);
          if (response.ok) {
            requestId.current = null;
            setPreview(null);
            setImage("");
            router.refresh();
          }
        } catch {
          setMessage(t("Не удалось сохранить. Повторите попытку."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <input type="hidden" name="action" value={action} />
      {id && <input type="hidden" name="id" value={id} />}
      {action === "upload" && (
        <>
          <label>
            {t("Фотография до 5 МБ")}
            <input
              name="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(event) => {
                setImage("");
                const file = event.target.files?.[0];
                const problem = !file
                  ? ""
                  : !["image/jpeg", "image/png", "image/webp"].includes(
                        file.type,
                      )
                    ? t("Подойдёт только фотография JPG, PNG или WebP.")
                    : file.size > 5242880
                      ? t("Размер фотографии должен быть до 5 МБ.")
                      : "";
                // Негодный файл не отправляется: браузер покажет ту же причину у поля.
                event.target.setCustomValidity(problem);
                setMessage(problem);
                if (file && !problem) {
                  const reader = new FileReader();
                  reader.onload = () => setImage(String(reader.result));
                  reader.readAsDataURL(file);
                }
              }}
            />
          </label>
          <p className="text-sm text-muted-foreground">
            {t(
              "JPG, PNG или WebP. После проверки фотография появится в каталоге.",
            )}
          </p>
          {image && (
            <Image
              unoptimized
              alt={t("Предварительный просмотр")}
              src={image}
              width={96}
              height={96}
              className="size-24 rounded-full object-cover"
            />
          )}
        </>
      )}
      {children}
      {preview && (
        <aside
          aria-label={t("Предварительный просмотр отзыва")}
          className="rounded-xl bg-muted p-4"
        >
          <p className="font-semibold">
            {action === "reply" ? t("Ответ преподавателя") : preview.author}
            {preview.stars && " · " + preview.stars + " / 5"}
          </p>
          <p className="mt-2 whitespace-pre-wrap break-words">{preview.text}</p>
          <p className="mt-3 text-sm">
            {t("Проверьте текст. Не публикуйте контакты и данные ребёнка.")}
          </p>
        </aside>
      )}
      <button
        disabled={busy}
        className="justify-self-start rounded-full bg-primary px-5 py-2.5 font-bold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
      >
        {needsPreview && !preview ? t("Предварительный просмотр") : label}
      </button>
      <span role="status" className="text-sm">
        {message}
      </span>
    </form>
  );
}
