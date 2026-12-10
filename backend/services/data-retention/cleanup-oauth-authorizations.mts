import { deleteExpiredOAuthAuthorizationBatch } from '@services/oauth'
import { runBoundedBatches } from './run-bounded-batches.mts'

type CleanupResult = { deleted: number; hasMore: boolean }

export async function cleanupExpiredOAuthAuthorizations(options: {
  batchSize?: number
  maxBatches: number
  authorizationIds?: readonly string[]
}): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: Each DELETE selects a capped page by authorization expiry. The deleted count controls whether to select another page.
  return runBoundedBatches(options, async batchSize =>
    deleteExpiredOAuthAuthorizationBatch(batchSize, {
      authorizationIds: options.authorizationIds,
    }),
  )
}
