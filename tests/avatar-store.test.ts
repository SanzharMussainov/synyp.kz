import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { it, expect } from "vitest";
import { avatarStore } from "../src/modules/teacher-profiles/avatar-store";

it("разделяет версии, сохраняет старую при замене, запрещает перезапись и traversal", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "synyp-avatar-test-"));
  try {
    const store = avatarStore(root);
    const bytes = await sharp({
      create: { width: 2, height: 3, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer();
    const first = await store.stage(bytes, "image/png");
    await expect(store.read("approved", first)).rejects.toMatchObject({
      code: "ENOENT",
    });
    await store.promote(first);
    const old = await store.read("approved", first);
    const replacement = await store.stage(bytes, "image/png");
    expect(first).not.toBe(replacement);
    expect(await store.read("approved", first)).toEqual(old);
    await expect(store.promote(first)).resolves.toBeUndefined();
    expect(() => store.read("pending", "../private")).toThrow();
    await store.remove("pending", replacement);
    await expect(store.read("pending", replacement)).rejects.toMatchObject({
      code: "ENOENT",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
