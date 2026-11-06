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
