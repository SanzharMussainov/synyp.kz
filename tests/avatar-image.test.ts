import { expect, it } from "vitest";
import sharp from "sharp";
import {
  avatarThumbnail,
  maxAvatarBytes,
  prepareAvatar,
} from "../src/modules/teacher-profiles/avatar-image";

const source = () =>
  sharp({ create: { width: 12, height: 6, channels: 3, background: "red" } });
it.each(["jpeg", "png", "webp"] as const)(
  "нормализует %s и удаляет метаданные",
  async (format) => {
    const bytes = await source()
      .toFormat(format)
      .withExif({ IFD0: { Artist: "Synthetic" } })
      .toBuffer();
    const result = await prepareAvatar(bytes, "image/" + format);
    const meta = await sharp(result).metadata();
    expect(meta).toMatchObject({ width: 384, height: 384, format: "webp" });
    expect(meta.exif).toBeUndefined();
  },
);
it("отклоняет поддельный MIME и SVG", async () => {
  await expect(
    prepareAvatar(await source().png().toBuffer(), "image/jpeg"),
  ).rejects.toThrow();
  await expect(
    prepareAvatar(Buffer.from("<svg/>"), "image/svg+xml"),
  ).rejects.toThrow();
});
it("отклоняет файл сверх лимита", async () => {
  await expect(
    prepareAvatar(Buffer.alloc(maxAvatarBytes + 1), "image/png"),
  ).rejects.toThrow();
});
it("отклоняет чрезмерное разрешение, GIF и повреждённый файл", async () => {
  const wide = await sharp({
    create: { width: 8193, height: 1, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  await expect(prepareAvatar(wide, "image/png")).rejects.toThrow();
  const pixels = await sharp({
    create: { width: 5000, height: 4000, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  await expect(prepareAvatar(pixels, "image/png")).rejects.toThrow();
  await expect(
    prepareAvatar(Buffer.from("GIF89a"), "image/gif"),
  ).rejects.toThrow();
  await expect(
    prepareAvatar(Buffer.from("89504e470d0a1a0a", "hex"), "image/png"),
  ).rejects.toThrow();
});
it("отклоняет анимированный WebP", async () => {
  const buffer = Buffer.concat([
    Buffer.alloc(12 * 12 * 3, 0),
    Buffer.alloc(12 * 12 * 3, 255),
  ]);
  const animated = await sharp(buffer, {
    raw: { width: 12, height: 24, channels: 3, pageHeight: 12 },
  })
    .webp({ loop: 0, delay: [100, 100] })
    .toBuffer();
  expect((await sharp(animated).metadata()).pages).toBe(2);
  await expect(prepareAvatar(animated, "image/webp")).rejects.toThrow();
});
it("уменьшенная копия: 128 px WebP, меньше оригинала, из памяти при повторе", async () => {
  // A photo-like source: noise keeps the stored 384 px file at a realistic size.
  const noise = Buffer.from(
    Array.from({ length: 600 * 400 * 3 }, (_, i) => (i * 7919) % 251),
  );
  const stored = await prepareAvatar(
    await sharp(noise, { raw: { width: 600, height: 400, channels: 3 } })
      .jpeg()
      .toBuffer(),
    "image/jpeg",
  );
  const small = await avatarThumbnail("thumb-test", stored, 128);
  expect(small).not.toBeNull();
  expect(await sharp(small!).metadata()).toMatchObject({
    width: 128,
    height: 128,
    format: "webp",
  });
  expect(small!.length).toBeLessThan(stored.length / 3);
  expect(await avatarThumbnail("thumb-test", stored, 128)).toBe(small);
});
it("уменьшенная копия повреждённого файла — null, отдаётся оригинал", async () => {
  expect(
    await avatarThumbnail("broken-test", Buffer.from("RIFF0000WEBP"), 128),
  ).toBeNull();
});
