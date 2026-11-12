import type { ReactNode } from "react";
const colors = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  pending: "border-amber-200 bg-amber-50 text-amber-950",
  danger: "border-rose-200 bg-rose-50 text-rose-900",
  info: "border-blue-200 bg-blue-50 text-blue-900",
  neutral: "border-slate-200 bg-slate-50 text-slate-700",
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
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${colors[tone]}`}
    >
      {children}
    </span>
  );
}
export function StatusNotice({
  children,
  tone = "info",
  onClose,
}: {
  children: ReactNode;
  tone?: keyof typeof colors;
  onClose?: () => void;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      aria-live={tone === "danger" ? "assertive" : "polite"}
      className={`my-4 flex items-start justify-between gap-4 rounded-xl border p-4 text-sm ${colors[tone]}`}
    >
      <div className="min-w-0 break-words">{children}</div>
      {onClose && (
        <button
          type="button"
          aria-label="Закрыть сообщение"
          className="shrink-0 rounded px-2 font-semibold focus-visible:outline-2"
          onClick={onClose}
        >
          ×
        </button>
      )}
    </div>
  );
}
