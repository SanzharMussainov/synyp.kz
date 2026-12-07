import { requireUser } from "@/modules/auth/service";
import { files } from "@/modules/reviews/service";
import { db } from "@/lib/db";
import { publicTeacher } from "@/modules/catalog/service";
import {
  avatarThumbnail,
  avatarThumbnailSizes,
} from "@/modules/teacher-profiles/avatar-image";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
  };
  const missing = () => new Response(null, { status: 404, headers });
  // `?size=128`: a small copy for badges (avatarThumbnail). Only the listed sizes exist;
  // any other value is not found rather than another variant to compute.
  const size = new URL(request.url).searchParams.get("size");
  if (size !== null && !avatarThumbnailSizes.includes(Number(size)))
    return missing();
  const row = await db.teacherContribution.findFirst({
    where: { id, kind: "AVATAR", status: { in: ["APPROVED", "PENDING"] } },
  });
  if (!row?.fileKey) return missing();
  if (row.status === "APPROVED") {
    const profile = await db.teacherProfile.findUnique({
      where: { userId: row.teacherId },
      select: { slug: true },
    });
    if (!profile?.slug || !(await publicTeacher(profile.slug))) {
      const actor = await requireUser(request.headers, [
        "TEACHER",
        "ADMIN",
      ]).catch(() => null);
      if (!actor || (actor.role === "TEACHER" && actor.id !== row.teacherId))
        return missing();
    }
  } else {
    const actor = await requireUser(request.headers, [
      "TEACHER",
      "ADMIN",
    ]).catch(() => null);
    if (!actor || (actor.role === "TEACHER" && actor.id !== row.teacherId))
      return missing();
  }
  try {
    const stored = await files().read(
      row.status === "APPROVED" ? "approved" : "pending",
      row.fileKey,
    );
    const bytes =
      (size !== null &&
        (await avatarThumbnail(row.fileKey, stored, Number(size)))) ||
      stored;
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, "Content-Type": "image/webp" },
    });
  } catch {
    return missing();
  }
}
