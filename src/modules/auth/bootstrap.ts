import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { hashPassword } from "./password";
import { emailSchema, passwordSchema } from "./validation";
import { DomainError } from "./errors";
import { requestToken } from "./service";
// Creating an ADMIN is an operator action: the database refuses it from synyp_runtime
// (migration 202611090002). Pass the operator (owner) client, see scripts/operator-db.ts.
export async function bootstrapAdmin(
  emailInput: string,
  passwordInput: string,
  operator: PrismaClient,
) {
  const email = emailSchema.parse(emailInput);
  const password = await hashPassword(passwordSchema.parse(passwordInput));
  await operator.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(28371910)`;
    if (await tx.user.count({ where: { role: "ADMIN" } }))
      throw new DomainError(409, "Первый администратор уже создан.");
    const id = randomUUID();
    await tx.user.create({
      data: {
        id,
        email,
        role: "ADMIN",
        name: "Администратор",
        accounts: {
          create: { accountId: id, providerId: "credential", password },
        },
      },
    });
    await tx.auditEvent.create({
      data: { actorId: id, targetId: id, action: "ADMIN_BOOTSTRAPPED" },
    });
  });
  await requestToken(email, "VERIFY_EMAIL");
}
