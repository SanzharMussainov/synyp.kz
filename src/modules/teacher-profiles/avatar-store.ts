import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  link,
  unlink,
  readdir,
  open,
} from "node:fs/promises";
import path from "node:path";
import { prepareAvatar } from "./avatar-image";

export type AvatarArea = "pending" | "approved";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function avatarStore(root: string) {
  if (!path.isAbsolute(root))
    throw new Error("Требуется абсолютный путь к хранилищу.");
  const resolved = path.resolve(root);
  const project = path.resolve(/*turbopackIgnore: true*/ process.cwd());
  if (resolved === project || resolved.startsWith(project + path.sep))
    throw new Error("Хранилище должно находиться вне каталога приложения.");
  function file(area: AvatarArea, id: string) {
    if (!uuid.test(id))
      throw new Error("Некорректный идентификатор фотографии.");
    return path.join(resolved, area, id + ".webp");
  }
  async function directory(area: AvatarArea) {
    await mkdir(path.join(resolved, area), { recursive: true, mode: 0o700 });
  }
  return {
    async stage(input: Buffer, mime: string) {
      const bytes = await prepareAvatar(input, mime);
      const id = randomUUID();
      await directory("pending");
      await writeFile(file("pending", id), bytes, { flag: "wx", mode: 0o600 });
      const handle = await open(file("pending", id), "r+");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      return id;
    },
    async promote(id: string) {
      await directory("approved");
      // A hard link publishes a complete immutable inode atomically. Both areas share a volume.
      try {
        await link(file("pending", id), file("approved", id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        // A prior transaction may have rolled back after publication of the file.
        const [pending, approved] = await Promise.all([
          readFile(file("pending", id)),
          readFile(file("approved", id)),
        ]);
        if (!pending.equals(approved))
          throw new Error("Нарушена целостность фотографии.");
      }
    },
    read(area: AvatarArea, id: string) {
      return readFile(file(area, id));
    },
    async list(area: AvatarArea) {
      await directory(area);
      return (await readdir(path.join(resolved, area)))
        .filter(
          (name) => name.endsWith(".webp") && uuid.test(name.slice(0, -5)),
        )
        .map((name) => name.slice(0, -5));
    },
    async remove(area: AvatarArea, id: string) {
      await unlink(file(area, id)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    },
  };
}
