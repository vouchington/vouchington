import { isSerializationFailure } from '@vouchington/postgres'
import { runSequentially } from '@modules/utils/run-sequentially'
import { beginTransaction } from '@data-stores/psql'
import { insertCopyrightCachePurgeInTransaction } from './action-delivery-cache-purge.mts'
import {
  repairFailedImageDeliveryMutation,
  lockImageDeliveryMutation,
} from '@services/media-delivery-safety'
import { prepublishCopyrightImagePlacementDenial } from './action-delivery-edge.mts'
import {
  failCopyrightActionIntent,
  renewCopyrightActionIntentLease,
  type CopyrightClaimedActionIntent,
} from './action-delivery-state.mts'

export async function compensateCopyrightActionFailure(
  intent: CopyrightClaimedActionIntent,
  now: Date,
  restorePublishedTuple: { placementId: string; revision: number; imageId: string } | null,
  error: unknown,
): Promise<'blocked'> {
  const failureMessage = error instanceof Error ? error.message : String(error)
  const result = await failCopyrightActionIntent({
    intentId: intent.id,
    leaseToken: intent.lease_token,
    failedAt: now,
    failureMessage,
    beforeRelease: async () => {
      if (intent.action === 'withhold' && intent.image_id)
        await repairFailedImageDeliveryMutation({ imageIds: [intent.image_id] })
      if (restorePublishedTuple) {
        await using denial = await beginTransaction()
        if (!(await renewCopyrightActionIntentLease(intent.id, intent.lease_token, denial))) return
        await runSequentially([
          () =>
            lockImageDeliveryMutation(denial, {
              placementIds: [restorePublishedTuple.placementId],
            }),
          () =>
            prepublishCopyrightImagePlacementDenial(
              { ...restorePublishedTuple },
              { query: denial, placementLocked: true },
            ),
          () =>
            insertCopyrightCachePurgeInTransaction(
              { intentId: intent.id, isLegalRemoval: true },
              denial,
            ),
        ])
        await denial.commit()
      }
    },
  })
  if (result === 'not_claimed') throw error
  if (result === 'retrying') throw error
  if (result === 'failed') {
    const conflict = error as { status?: number; cause?: unknown } | null
    if (conflict?.status === 409 && isSerializationFailure(conflict.cause)) throw error
    return 'blocked'
  }
  throw error
}
