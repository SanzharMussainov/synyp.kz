import { PrismaPg } from "@prisma/adapter-pg";
import type { Transaction } from "@prisma/driver-adapter-utils";

// Prisma may fan out nested relation reads on a transaction's single connection.
// pg 8.23 deprecates concurrent client.query calls. Queue the adapter operations
// per transaction, retaining its connection, isolation, results and original errors.
export function serializeTransaction(tx: Transaction): Transaction {
  let pending: Promise<unknown> = Promise.resolve();
  const run = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = pending.then(operation);
    pending = result.catch(() => undefined);
    return result;
  };
  const query = tx.queryRaw.bind(tx);
  const execute = tx.executeRaw.bind(tx);
  const commit = tx.commit.bind(tx);
  const rollback = tx.rollback.bind(tx);
  tx.queryRaw = (input) => run(() => query(input));
  tx.executeRaw = (input) => run(() => execute(input));
  tx.commit = () => run(commit);
  tx.rollback = () => run(rollback);
  return tx;
}

export class SerialPrismaPg extends PrismaPg {
  override async connect() {
    const adapter = await super.connect();
    const start = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolation) =>
      serializeTransaction(await start(isolation));
    return adapter;
  }
}
