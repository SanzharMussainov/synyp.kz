import { expect, it, vi } from "vitest";
import type { Transaction, SqlQuery } from "@prisma/driver-adapter-utils";
import { serializeTransaction } from "../src/lib/serial-pg";

it("queues one transaction's operations and cleanup, preserving original failures", async () => {
  const order: string[] = [];
  const failure = Object.assign(new Error("synthetic"), { code: "23514" });
  const tx = {
    queryRaw: vi.fn(async () => {
      order.push("query");
      await new Promise((resolve) => setTimeout(resolve, 10));
      throw failure;
    }),
    executeRaw: vi.fn(async () => {
      order.push("execute");
      return 1;
    }),
    commit: vi.fn(async () => {
      order.push("commit");
    }),
    rollback: vi.fn(async () => {
      order.push("rollback");
    }),
  } as unknown as Transaction;
  const serial = serializeTransaction(tx);
  const query = { sql: "synthetic", args: [], argTypes: [] } as SqlQuery;
  const results = await Promise.allSettled([
    serial.queryRaw(query),
    serial.executeRaw(query),
    serial.rollback(),
  ]);
  expect(results[0]).toEqual({ status: "rejected", reason: failure });
  expect(order).toEqual(["query", "execute", "rollback"]);
});

it("savepoint methods using executeRaw do not deadlock", async () => {
  const tx = {
    queryRaw: vi.fn(),
    executeRaw: vi.fn(async () => 0),
    commit: vi.fn(),
    rollback: vi.fn(),
    async createSavepoint(this: Transaction, name: string) {
      await this.executeRaw({
        sql: `SAVEPOINT ${name}`,
        args: [],
        argTypes: [],
      });
    },
  } as unknown as Transaction;
  const originalExecute = tx.executeRaw;
  const serial = serializeTransaction(tx);
  await serial.createSavepoint!("synthetic");
  expect(originalExecute).toHaveBeenCalledOnce();
});
