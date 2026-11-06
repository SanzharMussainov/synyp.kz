import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { avatarStore } from "@/modules/teacher-profiles/avatar-store";

export function files() {
  const root =
    process.env.SYNYP_AVATAR_ROOT ||
    (process.env.DEPLOYMENT_ENV === "production"
      ? ""
      : path.join(os.homedir(), ".synyp", "avatars"));
  return avatarStore(root);
}
// Writers hold a shared transaction lock while creating files and changing references.
// This exclusive lock makes orphan cleanup safe even after crashes or transaction rollback.
export async function cleanAvatarFiles() {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(709381)::text`;
      const active = await tx.teacherContribution.findMany({
        where: { kind: "AVATAR", status: { in: ["PENDING", "APPROVED"] } },
        select: { fileKey: true, status: true },
      });
      let removed = 0;
      const store = files();
      for (const area of ["pending", "approved"] as const) {
        const status = area === "pending" ? "PENDING" : "APPROVED";
        const keys = new Set(
          active
            .filter((row) => row.status === status)
            .map((row) => row.fileKey),
        );
        for (const key of await store.list(area)) {
          if (!keys.has(key)) {
            await store.remove(area, key);
            removed++;
          }
        }
      }
      return removed;
    },
    { timeout: 30000 },
  );
}
