import mongoose from 'mongoose';

// MongoDB transactions for money movements: an order or payout changing state
// and the ledger entries for it are saved together, or not at all.
//
// With transactionAsyncLocalStorage on, every Mongoose call made inside
// inTransaction() (queries, saves, insertMany, aggregates) automatically uses
// the transaction's session, so services don't pass { session } around.
//
// Transactions need a replica set. Every MongoDB Atlas cluster (the free M0
// tier included) is one. A plain local `mongod` is not: in development TICSTO
// then warns and runs without transactions; in production it refuses to start
// (see connectDB). Tests use an in-memory one-node replica set.
mongoose.set('transactionAsyncLocalStorage', true);

let supported = null;

// Asks the server whether it is a replica set member or a sharded cluster.
export async function detectTransactionSupport(connection = mongoose.connection) {
  const hello = await connection.db.admin().command({ hello: 1 });
  supported = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  return supported;
}

export const transactionsSupported = () => supported;

export const currentSession = () => mongoose.transactionAsyncLocalStorage?.getStore()?.session ?? null;

// Runs fn in one transaction and returns its result. Called inside another
// inTransaction(), it simply joins that one. MongoDB may run fn more than
// once (it retries on a write conflict, e.g. the webhook and the redirect
// confirming the same payment at the same moment), so fn must only touch the
// database: never call Flutterwave or any other outside service from it.
export async function inTransaction(fn) {
  if (currentSession()) return fn();
  if (supported === null) await detectTransactionSupport();
  if (!supported) return fn();
  return mongoose.connection.transaction(() => fn());
}
