import { deleteExpiredOAuthAuthorizationBatch } from '@services/oauth'
import { runBoundedBatches } from './run-bounded-batches.mts'

type CleanupResult = { deleted: number; hasMore: boolean }

export async function cleanupExpiredOAuthAuthorizations(options: {
  batchSize?: number
  maxBatches: number
  authorizationIds?: readonly string[]
}): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: at most maxBatches bounded pages of batchSize rows per run; a short page ends the run
  return runBoundedBatches(options, async batchSize =>
    deleteExpiredOAuthAuthorizationBatch(batchSize, {
      authorizationIds: options.authorizationIds,
    }),
  )
}
