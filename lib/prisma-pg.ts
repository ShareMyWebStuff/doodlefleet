import { PrismaPg } from "@prisma/adapter-pg";

type PgAdapter = Awaited<ReturnType<PrismaPg["connect"]>>;
type PgTransaction = Awaited<ReturnType<PgAdapter["startTransaction"]>>;

function sequentialTransaction(transaction: PgTransaction): PgTransaction {
  // A transaction owns one pg connection. Prisma's relation loader can fan
  // out even a single awaited findMany into simultaneous adapter queries.
  let tail = Promise.resolve();
  function queue<Args extends unknown[], Result>(method: (...args: Args) => Promise<Result>) {
    return (...args: Args): Promise<Result> => {
      const result = tail.then(() => method.apply(transaction, args));
      // A failed statement must still allow rollback/savepoint recovery.
      tail = result.then(() => undefined, () => undefined);
      return result;
    };
  }
  return {
    provider: transaction.provider,
    adapterName: transaction.adapterName,
    options: transaction.options,
    queryRaw: queue(transaction.queryRaw),
    executeRaw: queue(transaction.executeRaw),
    commit: queue(transaction.commit),
    rollback: queue(transaction.rollback),
    ...(transaction.createSavepoint ? { createSavepoint: queue(transaction.createSavepoint) } : {}),
    ...(transaction.rollbackToSavepoint ? { rollbackToSavepoint: queue(transaction.rollbackToSavepoint) } : {}),
    ...(transaction.releaseSavepoint ? { releaseSavepoint: queue(transaction.releaseSavepoint) } : {}),
  };
}

function sequentialAdapter(adapter: PgAdapter): PgAdapter {
  const startTransaction = adapter.startTransaction.bind(adapter);
  adapter.startTransaction = async (...args) => sequentialTransaction(await startTransaction(...args));
  return adapter;
}

/** Serialize each transaction; independent pooled connections stay concurrent. */
export class SequentialPrismaPg extends PrismaPg {
  override async connect() {
    return sequentialAdapter(await super.connect());
  }
  override async connectToShadowDb() {
    return sequentialAdapter(await super.connectToShadowDb());
  }
}
