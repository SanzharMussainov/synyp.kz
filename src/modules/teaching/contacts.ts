// Сохраняем категории подозрений, а не копии контактов в аудит/логи.
export function contactFlags(...values: string[]) {
  const value = values
    .join(" ")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
  const flags: string[] = [];
  if (
    /[\p{L}\d._%+-]+\s*@\s*[\p{L}\d.-]+\s*\.\s*[\p{L}]{2,}/iu.test(value) ||
    /(?:^|\s)(?:собака|at)(?:\s).*(?:\s)(?:точка|dot)(?:\s|$)/iu.test(value)
  )
    flags.push("EMAIL");
  if (/(?:\+?\d[\d\s().-]{7,}\d)/u.test(value)) flags.push("PHONE");
  if (
    /(?:https?:\/\/|www\.|[\p{L}\d-]+\.(?:kz|com|ru|org|net|me)\b)/iu.test(
      value,
    )
  )
    flags.push("URL");
  if (
    /(?:whats\s*app|ватсап|ватсапп|ватцап|telegram|телеграм|t\.me|wa\.me|@[a-z\d_]{3,})/iu.test(
      value,
    )
  )
    flags.push("MESSENGER");
  return flags;
}
