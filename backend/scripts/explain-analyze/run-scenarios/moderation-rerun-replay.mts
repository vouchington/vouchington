import type { TransactionQuery } from '@data-stores/psql'
import { runAndCapture } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

/** Restore a mutation's input before EXPLAIN replays the captured SQL. */
export async function captureRerunMutation(
  transaction: TransactionQuery,
  scenario: string,
  run: () => Promise<unknown>,
  queryName: string,
): Promise<void> {
  await runAndCapture(
    scenario,
    () => withRolledBackCapture(transaction, run),
    undefined,
    queryName,
    {
      transaction,
    },
  )
}
