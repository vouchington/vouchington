import { beginTransaction } from '@data-stores/psql'
import { runSequentially } from '@modules/utils/run-sequentially'
import { insertCopyrightCachePurgeInTransaction } from './action-delivery-cache-purge.mts'
import { prepublishCopyrightImagePlacementDenial } from './action-delivery-edge.mts'
import {
  completeCopyrightActionIntentInTransaction,
  renewCopyrightActionIntentLease,
} from './action-delivery-state.mts'
import { readCopyrightActionDeliveryForCompletion } from './action-delivery-facts.mts'

/**
 * Denies a restored placement tuple and records the intent outcome: the denial and the
 * legal-removal purge it owes commit together in the caller's transaction, then a second
 * lease-fenced transaction commits the outcome. The purge retries on its own until it succeeds.
 */
export async function denyRestoreThenComplete(input: {
  intentId: string
  leaseToken: string
  tuple: { placementId: string; revision: number; imageId: string }
  outcome: 'blocked' | 'stale'
  completedAt: Date
  failureMessage: string
  transaction: Awaited<ReturnType<typeof beginTransaction>>
}): Promise<'completed' | 'not_claimed'> {
  if (!(await renewCopyrightActionIntentLease(input.intentId, input.leaseToken, input.transaction)))
    return 'not_claimed'
  await runSequentially([
    () => prepublishCopyrightImagePlacementDenial({ ...input.tuple }, { query: input.transaction }),
    () =>
      insertCopyrightCachePurgeInTransaction(
        { intentId: input.intentId, isLegalRemoval: true },
        input.transaction,
      ),
  ])
  await input.transaction.commit()
  await using receipt = await beginTransaction()
  const legal = await readCopyrightActionDeliveryForCompletion(
    input.intentId,
    input.leaseToken,
    receipt,
  )
  if (!legal) {
    await receipt.commit()
    return 'not_claimed'
  }
  await completeCopyrightActionIntentInTransaction({
    intentId: input.intentId,
    leaseToken: input.leaseToken,
    outcome: input.outcome,
    completedAt: input.completedAt,
    failureMessage: input.failureMessage,
    query: receipt,
  })
  await receipt.commit()
  return 'completed'
}
