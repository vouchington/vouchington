import { beginTransaction, type TransactionQuery } from '@data-stores/psql'

/** Give a borrowed-query service a real transaction that always rolls back on disposal. */
export async function withPostgresTransactionForTest<Result>(
  operation: (query: TransactionQuery) => Promise<Result>,
  afterQuery?: { marker: string; complete: () => void | Promise<void> },
): Promise<Result> {
  await using query = await beginTransaction()
  if (!afterQuery) return await operation(query)
  const observed = Object.assign(
    async (input: Parameters<TransactionQuery>[0], values?: Parameters<TransactionQuery>[1]) => {
      // Forward the service statement unchanged so the marker observes its real transaction.
      const result = await query(input, values)
      const text = typeof input === 'string' ? input : input.text
      if (text.includes(afterQuery.marker)) await afterQuery.complete()
      return result
    },
    { client: query.client },
  ) as TransactionQuery
  return await operation(observed)
}

/** A rolled-back transaction on a pool the test chose, such as one with its own startup options. */
export async function withPostgresPoolTransactionForTest<Result>(
  options: Pick<NonNullable<Parameters<typeof beginTransaction>[0]>, 'client' | 'serializable'>,
  operation: (query: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  await using query = await beginTransaction(options)
  return await operation(query)
}

/** Commit an owned service transaction after assertions inside its callback. */
export async function withCommittedPostgresTransactionForTest<Result>(
  operation: (query: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  await using query = await beginTransaction()
  const result = await operation(query)
  await query.commit()
  return result
}

/** Keep a stable snapshot while a separate transaction changes the test fixture. */
export async function withRepeatableReadPostgresTransactionForTest<Result>(
  operation: (query: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  await using query = await beginTransaction({ isolationLevel: 'repeatable read' })
  return await operation(query)
}

/** Assign an XID before installing a lock observer for a transaction that will write later. */
export async function assignPostgresTransactionIdForTest(query: TransactionQuery): Promise<void> {
  await query('/* assignTestPostgresTransactionId */ SELECT pg_current_xact_id()')
}

/** Wrap a borrowed TransactionQuery to count queries and peak concurrency in flight. */
export function trackTransactionQueriesForTest(query: TransactionQuery): {
  query: TransactionQuery
  getStats: () => { queryCount: number; maxInFlight: number }
} {
  let inFlight = 0
  let maxInFlight = 0
  let queryCount = 0
  const tracked = Object.assign(
    async (input: Parameters<TransactionQuery>[0], values?: Parameters<TransactionQuery>[1]) => {
      inFlight += 1
      queryCount += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        return await query(input, values)
      } finally {
        inFlight -= 1
      }
    },
    { client: query.client },
  ) as TransactionQuery
  return {
    query: tracked,
    getStats: () => ({ queryCount, maxInFlight }),
  }
}
