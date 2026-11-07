import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { classifyDatabase } from "@/lib/db-target";
import { avatarStore } from "@/modules/teacher-profiles/avatar-store";

export function avatarRoot() {
  const explicit = process.env.SYNYP_AVATAR_ROOT;
  if (explicit) return explicit;
  // Production requires an explicit absolute path; avatarStore rejects the empty one.
  if (process.env.DEPLOYMENT_ENV === "production") return "";
  // The shared default belongs to the main local environment. A test database must use
  // its own directory, otherwise orphan cleanup would delete the main environment photos.
  if (classifyDatabase(process.env.DATABASE_URL).kind === "isolated-test")
    throw new Error("Для тестовой БД задайте отдельный SYNYP_AVATAR_ROOT.");
  return path.join(os.homedir(), ".synyp", "avatars");
}
export function files() {
  return avatarStore(avatarRoot());
}
// Writers hold a shared transaction lock while creating files and changing references.
// This exclusive lock makes orphan cleanup safe even after crashes or transaction rollback.
// With dryRun the same files are only counted.
export async function cleanAvatarFiles(options: { dryRun?: boolean } = {}) {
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
            if (!options.dryRun) await store.remove(area, key);
            removed++;
          }
        }
      }
      return removed;
    },
    { timeout: 30000 },
  );
}
