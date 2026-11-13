// Tests play the trusted administrative tool (scripts/finance-admin.ts): they list the
// pending declaration decisions through the synyp_finance_admin connection and confirm
// them with a TOTP code of an enrolled administrator (migration 202611110001).
import pg from "pg";
import { randomUUID } from "node:crypto";
import { db as fixture } from "./fixture-db";
import { operatorEnroll } from "./mfa-helper";
import { totp } from "@/modules/auth/totp";
import {
  confirmReviews,
  listPendingReviews,
} from "@/admin-tools/review-confirm";
import {
  confirmTransfers,
  listPendingTransfers,
} from "@/admin-tools/transfer-confirm";
import {
  confirmStatementActions,
  listPendingStatementActions,
} from "@/admin-tools/statement-action-confirm";
import {
  confirmWeekRevisions,
  listPendingWeekRevisions,
} from "@/admin-tools/week-revision-confirm";

import {
  confirmStatementIssues,
  issuePrisma,
  prepareStatementIssues,
} from "@/admin-tools/statement-issue-confirm";

import { confirmAll, listAllPending } from "@/admin-tools/combined-confirm";

export type Confirmer = { email: string; secret: string };

/** A distinct synthetic administrator, so that each batch has a fresh TOTP step. */
export async function freshConfirmer(): Promise<Confirmer> {
  const email = `confirm-${randomUUID().slice(0, 8)}@example.test`;
  const user = await fixture.user.create({
    data: {
      email,
      name: "Синтетический администратор",
      emailVerified: true,
      role: "ADMIN",
    },
  });
  const { secret } = await operatorEnroll(user.id);
  return { email, secret };
}

/** The next TOTP step the database will accept for this administrator. */
export async function usableStep(email: string) {
  const [row] = await fixture.$queryRaw<{ last: bigint | null }[]>`
    SELECT f.last_step AS last FROM synyp_admin.mfa_factor f
    JOIN "User" u ON u."id" = f.user_id WHERE u."email" = ${email}`;
  const last = row?.last == null ? -1 : Number(row.last);
  for (;;) {
    const now = Math.floor(Date.now() / 30000);
    const step = Math.max(now, last + 1);
    if (step <= now + 1) return step;
    await new Promise((r) =>
      setTimeout(r, (step - 1) * 30000 - Date.now() + 50),
    );
  }
}

export async function financeAdminClient() {
  const client = new pg.Client({
    connectionString: process.env.FINANCE_ADMIN_DATABASE_URL,
  });
  await client.connect();
  return client;
}

/** Confirms every pending request as one batch; returns the batch id or null. */
export async function confirmPendingReviews(actor?: Confirmer) {
  const client = await financeAdminClient();
  try {
    const reviews = await listPendingReviews(client);
    if (!reviews.length) return null;
    const who = actor ?? (await freshConfirmer());
    const code = totp(who.secret, await usableStep(who.email));
    const result = await confirmReviews(client, {
      actorEmail: who.email,
      code,
      reviews,
    });
    if (result.status !== "CONFIRMED")
      throw new Error("Подтверждение отклонено: " + result.status);
    return result.batchId;
  } finally {
    await client.end();
  }
}

/** Confirms every pending bank-receipt request as one batch (migration 202611130001). */
export async function confirmPendingTransfers(actor?: Confirmer) {
  const client = await financeAdminClient();
  try {
    const transfers = await listPendingTransfers(client);
    if (!transfers.length) return null;
    const who = actor ?? (await freshConfirmer());
    const code = totp(who.secret, await usableStep(who.email));
    const result = await confirmTransfers(client, {
      actorEmail: who.email,
      code,
      transfers,
    });
    if (result.status !== "CONFIRMED")
      throw new Error("Подтверждение отклонено: " + result.status);
    return result.batchId;
  } finally {
    await client.end();
  }
}

/** Confirms every pending statement action as one batch (migration 202611130002). */
export async function confirmPendingStatementActions(actor?: Confirmer) {
  const client = await financeAdminClient();
  try {
    const actions = await listPendingStatementActions(client);
    if (!actions.length) return null;
    const who = actor ?? (await freshConfirmer());
    const code = totp(who.secret, await usableStep(who.email));
    const result = await confirmStatementActions(client, {
      actorEmail: who.email,
      code,
      actions,
    });
    if (result.status !== "CONFIRMED")
      throw new Error("Подтверждение отклонено: " + result.status);
    return result.batchId;
  } finally {
    await client.end();
  }
}

/** Confirms every pending week revision as one batch (migration 202611130003). */
export async function confirmPendingWeekRevisions(actor?: Confirmer) {
  const client = await financeAdminClient();
  try {
    const revisions = await listPendingWeekRevisions(client);
    if (!revisions.length) return null;
    const who = actor ?? (await freshConfirmer());
    const code = totp(who.secret, await usableStep(who.email));
    const result = await confirmWeekRevisions(client, {
      actorEmail: who.email,
      code,
      revisions,
    });
    if (result.status !== "CONFIRMED")
      throw new Error("Подтверждение отклонено: " + result.status);
    return result.batchId;
  } finally {
    await client.end();
  }
}

/**
 * Issues every requested statement as one batch (migration 202611130004): the lines are
 * calculated through the synyp_finance_admin connection, checked and stored by the
 * database, then confirmed with a TOTP code. Returns the batch id or null.
 */
export async function confirmPendingStatementIssues(actor?: Confirmer) {
  const client = await financeAdminClient();
  const prisma = issuePrisma(process.env.FINANCE_ADMIN_DATABASE_URL!);
  try {
    const { ready, refused } = await prepareStatementIssues(client, prisma);
    if (refused.length)
      throw new Error(
        "Выпуск не подготовлен: " + refused.map((r) => r.reason).join("; "),
      );
    if (!ready.length) return null;
    const who = actor ?? (await freshConfirmer());
    const code = totp(who.secret, await usableStep(who.email));
    const result = await confirmStatementIssues(client, {
      actorEmail: who.email,
      code,
      issues: ready,
    });
    if (result.status !== "CONFIRMED")
      throw new Error("Подтверждение отклонено: " + result.status);
    return result.batchId;
  } finally {
    await prisma.$disconnect();
    await client.end();
  }
}

/**
 * Confirms everything pending, of every kind, with ONE TOTP code (migration
 * 202611130005). Returns the combined batch id or null.
 */
export async function confirmEverything(actor?: Confirmer) {
  const client = await financeAdminClient();
  const prisma = issuePrisma(process.env.FINANCE_ADMIN_DATABASE_URL!);
  try {
    const { items, refused } = await listAllPending(client, prisma);
    if (refused.length)
      throw new Error(
        "Выпуск не подготовлен: " + refused.map((r) => r.reason).join("; "),
      );
    if (!items.length) return null;
    const who = actor ?? (await freshConfirmer());
    const code = totp(who.secret, await usableStep(who.email));
    const result = await confirmAll(client, {
      actorEmail: who.email,
      code,
      items,
    });
    if (result.status !== "CONFIRMED")
      throw new Error("Подтверждение отклонено: " + result.status);
    return result.batchId;
  } finally {
    await prisma.$disconnect();
    await client.end();
  }
}
