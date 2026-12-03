import type { ReactNode } from "react";
import { msg } from "@/i18n/core";
const colors = {
  success: "border-mint-line bg-mint text-mint-ink",
  pending: "border-sun-line bg-sun text-sun-ink",
  danger: "border-peach-line bg-peach text-peach-ink",
  info: "border-sky-line bg-sky text-sky-ink",
  neutral: "border-sand-line bg-sand text-sand-ink",
};
export function StatusBadge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: keyof typeof colors;
}) {
  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold ${colors[tone]}`}
    >
      {children}
    </span>
  );
}
/**
 * Кнопка закрытия есть только у уведомлений клиентских компонентов (onClose):
 * подпись на языке страницы передаёт вызывающий — closeLabel={t("Закрыть сообщение")}.
 */
export function StatusNotice({
  children,
  tone = "info",
  onClose,
  closeLabel = msg("Закрыть сообщение"),
}: {
  children: ReactNode;
  tone?: keyof typeof colors;
  onClose?: () => void;
  closeLabel?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      aria-live={tone === "danger" ? "assertive" : "polite"}
      className={`my-4 flex items-start justify-between gap-4 rounded-2xl border p-4 text-sm ${colors[tone]}`}
    >
      <div className="min-w-0 break-words">{children}</div>
      {onClose && (
        <button
          type="button"
          aria-label={closeLabel}
          className="shrink-0 rounded-full px-2 font-semibold focus-visible:outline-2"
          onClick={onClose}
        >
          ×
        </button>
      )}
    </div>
  );
}
