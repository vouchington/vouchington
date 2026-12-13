import { AsyncLocalStorage } from 'node:async_hooks'
import {
  beginTransaction,
  getTransactionClient,
  readPool,
  writePool,
  type TransactionQuery,
} from '@data-stores/psql'

export const fixtureTransaction = new AsyncLocalStorage<TransactionQuery>()

// Some selectors call pooled services without a QueryOptions parameter. Route only their
// ordinary queries through the fixture client. Explicit transactions still own their checkout.
export async function withRollbackFixture(run: (query: TransactionQuery) => Promise<void>) {
  await using transaction = await beginTransaction()
  const client = getTransactionClient(transaction)
  // Some services fan out pool reads with Promise.all. A single pg client must run
  // those statements serially, including when the first one rejects.
  let pending: Promise<unknown> = Promise.resolve()
  function enqueue(args: unknown[]) {
    const result = pending.then(() => Reflect.apply(client.query, client, args) as unknown)
    // Return errors to the caller while keeping the queue available for recovery.
    pending = Promise.allSettled([result])
    return result
  }

  using restore = new DisposableStack()
  for (const pool of new Set([readPool, writePool])) {
    const original = pool.query
    pool.query = new Proxy(original, {
      apply(target, receiver, args: unknown[]) {
        if (fixtureTransaction.getStore() !== transaction)
          return Reflect.apply(target, receiver, args) as unknown
        return enqueue(args)
      },
    })
    restore.defer(() => {
      pool.query = original
    })
  }
  try {
    await fixtureTransaction.run(transaction, run, transaction)
  } finally {
    await pending
  }
}
