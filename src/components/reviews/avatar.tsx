"use client";
import Image from "next/image";
import { useState } from "react";
// Initials shown when there is no photo. The account menu repeats them in its
// accessible name, so speech users can say what they see (WCAG 2.5.3).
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
  const [failed, setFailed] = useState<string | null>(null);
  if (!id || failed === id)
    return (
      <span
        role="img"
        aria-label={"Аватар: " + name}
        style={{ width: size, height: size }}
        className="inline-grid shrink-0 place-items-center rounded-full bg-peach font-bold text-peach-ink"
      >
        {initials(name)}
      </span>
    );
  return (
    <Image
      unoptimized
      src={"/api/avatars/" + id}
      width={size}
      height={size}
      alt={"Фото: " + name}
      className="shrink-0 rounded-full"
      onError={() => setFailed(id)}
    />
  );
}
