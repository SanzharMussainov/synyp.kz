import { isIP } from "node:net";

// Адрес клиента для лимитов частоты (аудит безопасности 4 декабря 2026 года). Доверяем
// только заголовку, который ставит наш обратный прокси: ops/Caddyfile задаёт его через
// header_up и тем самым заменяет значение, присланное клиентом; приложение в production
// доступно только через Caddy. Имя заголовка — SYNYP_CLIENT_IP_HEADER (задаёт
// compose.production.yaml). Без этой настройки, без заголовка или с неверным адресом
// адреса нет, и лимиты остаются общими на весь сайт (локальный запуск и тесты).
// X-Forwarded-For не читаем: его может прислать сам клиент.

/** IPv6 считаем по сети /64: у одного абонента обычно вся такая сеть. */
function ipv6Network(address: string) {
  const [head = "", tail = ""] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = address.includes("::")
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left;
  return (
    groups
      .slice(0, 4)
      .map((group) => parseInt(group, 16).toString(16))
      .join(":") + "::/64"
  );
}

export function clientIp(headers: Headers): string | null {
  const name = process.env.SYNYP_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (!name) return null;
  const value = headers.get(name)?.trim() ?? "";
  // Адрес IPv4 в виде IPv6 (::ffff:203.0.113.5) — это IPv4.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value)?.[1];
  if (mapped && isIP(mapped) === 4) return mapped;
  const version = isIP(value);
  if (version === 4) return value;
  // Адрес с зоной (fe80::1%eth0) или встроенным IPv4 в конце — не адрес абонента.
  if (version === 6 && !value.includes("%") && !value.includes("."))
    return ipv6Network(value.toLowerCase());
  return null;
}
