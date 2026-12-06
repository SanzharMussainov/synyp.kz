"use client";
import Image from "next/image";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
// Инициалы вместо фото. Меню аккаунта повторяет их в доступном имени кнопки, чтобы
// пользователь голосового управления мог назвать то, что видит (WCAG 2.5.3).
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("");
}
export function Avatar({
  id,
  name,
  size = 42,
}: {
  id: string | null;
  name: string;
  size?: number;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState<string | null>(null);
  if (!id || failed === id)
    return (
      <span
        role="img"
        aria-label={t("Аватар: {name}", { name })}
        style={{ width: size, height: size }}
        className="inline-grid shrink-0 place-items-center rounded-full bg-peach font-bold text-peach-ink"
      >
        {initials(name)}
      </span>
    );
  // Badges and the account menu take the 128 px copy instead of the stored 384 px file.
  return (
    <Image
      unoptimized
      src={"/api/avatars/" + id + (size <= 64 ? "?size=128" : "")}
      width={size}
      height={size}
      alt={t("Фото: {name}", { name })}
      className="shrink-0 rounded-full"
      onError={() => setFailed(id)}
    />
  );
}
