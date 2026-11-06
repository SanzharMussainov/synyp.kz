import { requireUser } from "@/modules/auth/service";
import { files } from "@/modules/reviews/service";
import { db } from "@/lib/db";
import { publicTeacher } from "@/modules/catalog/service";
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
    const bytes = await files().read(
      row.status === "APPROVED" ? "approved" : "pending",
      row.fileKey,
    );
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, "Content-Type": "image/webp" },
    });
  } catch {
    return missing();
  }
}
