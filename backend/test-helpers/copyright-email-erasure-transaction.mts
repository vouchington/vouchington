import { beginTransaction, psql, type TransactionQuery } from '@data-stores/psql'
import { vi } from 'vitest'
import { sweepUnlinkedCopyrightEmailIntakes } from '../services/copyright-notices/operational-retention-email-intakes.mts'

/** Exercise an owned intake page under the production isolation and real commit lifecycle. */
export async function withCopyrightEmailErasureTransaction<Result>(
  operation: (transaction: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  await using transaction = await beginTransaction({ isolationLevel: 'serializable' })
  const result = await operation(transaction)
  await transaction.commit()
  return result
}

/**
 * Run the real sweep at READ COMMITTED for owned storage and replay assertions. The SSI tests
 * exercise SERIALIZABLE separately. Vitest isolates modules per file. Use only in sequential tests.
 */
export async function sweepOwnedCopyrightEmailIntakeForCommit(
  sweepOptions: Parameters<typeof sweepUnlinkedCopyrightEmailIntakes>[0],
): ReturnType<typeof sweepUnlinkedCopyrightEmailIntakes> {
  const begin = psql.beginBoundedTransaction
  const spy = vi.spyOn(psql, 'beginBoundedTransaction').mockImplementation(options => {
    const { isolationLevel, ...boundedOptions } = options
    return begin(isolationLevel === 'serializable' ? boundedOptions : options)
  })
  try {
    return await sweepUnlinkedCopyrightEmailIntakes(sweepOptions)
  } finally {
    spy.mockRestore()
  }
}
