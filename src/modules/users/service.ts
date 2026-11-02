import { db } from "@/lib/db";
import { requireUser } from "@/modules/auth/service";
import { profileSchema } from "@/modules/auth/validation";
import { DomainError } from "@/modules/auth/errors";

export async function updateProfile(headers: Headers, input: unknown) {
  const user = await requireUser(headers);
  const data = profileSchema.parse(input);
  if (user.role !== "TEACHER" && data.displayName !== undefined)
    throw new DomainError(400, "Публичное имя доступно только преподавателям.");
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        phone: data.phone || null,
        city: data.city || null,
        ...(user.role === "TEACHER" && data.displayName
          ? { name: data.displayName }
          : {}),
      },
    });
    if (user.role === "TEACHER" && data.displayName)
      await tx.teacherProfile.update({
        where: { userId: user.id },
        data: { displayName: data.displayName },
      });
    await tx.auditEvent.create({
      data: { actorId: user.id, targetId: user.id, action: "PROFILE_UPDATED" },
    });
  });
}
export async function requestDeletion(headers: Headers) {
  const user = await requireUser(headers);
  await db.$transaction(async (tx) => {
    await tx.accountDeletionRequest.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        targetId: user.id,
        action: "DELETION_REQUESTED",
      },
    });
  });
}
