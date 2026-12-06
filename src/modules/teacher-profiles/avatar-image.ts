import sharp from "sharp";

export const maxAvatarBytes = 5 * 1024 * 1024;
const maxPixels = 16_000_000;
let processing = 0;

export async function prepareAvatar(input: Buffer, mime: string) {
  if (!input.length || input.length > maxAvatarBytes)
    throw new Error("Допустимый размер фотографии — до 5 МБ.");
  const format =
    mime === "image/jpeg"
      ? "jpeg"
      : mime === "image/png"
        ? "png"
        : mime === "image/webp"
          ? "webp"
          : null;
  const signature =
    format === "jpeg"
      ? input.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
      : format === "png"
        ? input.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
        : format === "webp" &&
          input.toString("ascii", 0, 4) === "RIFF" &&
          input.toString("ascii", 8, 12) === "WEBP";
  if (!signature) throw new Error("Формат файла не соответствует изображению.");
  if (processing >= 2)
    throw new Error("Обработка фотографий занята. Попробуйте позже.");
  processing++;
  try {
    const decoder = sharp(input, {
      limitInputPixels: maxPixels,
      failOn: "warning",
    });
    const meta = await decoder.metadata();
    if (
      meta.format !== format ||
      (meta.pages ?? 1) !== 1 ||
      Math.max(meta.width, meta.height) > 8192
    )
      throw new Error("Недопустимые параметры изображения.");
    return await decoder
      .autoOrient()
      .resize(384, 384, { fit: "cover", position: "centre" })
      .webp({ quality: 82 })
      .timeout({ seconds: 8 })
      .toBuffer();
  } finally {
    processing--;
  }
}

/** Sizes of the small copies served by `/api/avatars/<id>?size=…`: 128 px covers the
 * 40–48 px badges and account menu at up to 3x screen density. */
export const avatarThumbnailSizes: readonly number[] = [128];
const thumbnails = new Map<string, Buffer>();
const maxThumbnails = 1000;
let resizing = 0;

/**
 * A small copy of a stored avatar. The stored file is 384 px (`prepareAvatar`), about ten
 * times the bytes a badge needs, and catalog pages show a badge on every card. A stored
 * file never changes (a new photo gets a new key), so copies are kept in memory by key,
 * least recently used first out. The caller checks access before asking for a copy.
 * Busy or failed resizing returns null: the caller serves the stored file instead.
 */
export async function avatarThumbnail(
  key: string,
  stored: Buffer,
  size: number,
): Promise<Buffer | null> {
  const cacheKey = key + ":" + size;
  const cached = thumbnails.get(cacheKey);
  if (cached) {
    thumbnails.delete(cacheKey);
    thumbnails.set(cacheKey, cached);
    return cached;
  }
  if (resizing >= 2) return null;
  resizing++;
  try {
    const bytes = await sharp(stored, {
      limitInputPixels: 2048 * 2048,
      failOn: "warning",
    })
      .resize(size, size, { fit: "cover", position: "centre" })
      .webp({ quality: 80 })
      .timeout({ seconds: 4 })
      .toBuffer();
    thumbnails.set(cacheKey, bytes);
    if (thumbnails.size > maxThumbnails)
      thumbnails.delete(thumbnails.keys().next().value!);
    return bytes;
  } catch {
    return null;
  } finally {
    resizing--;
  }
}
