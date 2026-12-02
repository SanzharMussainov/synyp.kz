// Готовые картинки превью: рисование PNG — самая дорогая часть, поэтому картинка той же
// версии группы (ключ — данные карточки) хранится 10 минут, не больше 200 штук.
const cache = new Map<string, { at: number; png: ArrayBuffer }>();
const TTL = 10 * 60 * 1000;
const LIMIT = 200;

export async function cachedPng(
  key: string,
  render: () => Promise<ArrayBuffer>,
) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL) return hit.png;
  const png = await render();
  if (cache.size >= LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: now, png });
  return png;
}

export function pngResponse(png: ArrayBuffer) {
  return new Response(png, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=600",
    },
  });
}
