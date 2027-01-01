import type { TransactionQuery } from '@data-stores/psql'
import { listRetentionCandidates } from './cleanup-federation-candidates.mts'
import { deleteRetentionCandidates } from './cleanup-federation-delete.mts'
import type { FederationRetentionPage } from './cleanup-federation.types.mts'
import { getDataRetentionLimits } from './config.mts'
import {
  getFollowerDeliveryRetentionDays,
  getProfileShareRetentionDays,
  getPrunedSendNoteRetentionDays,
} from './follower-retention-windows.mts'

const DAY_MS = 24 * 60 * 60 * 1_000

export async function cleanupSweepWithQuery(
  options: { batchSize: number; now?: Date },
  query: TransactionQuery,
): Promise<FederationRetentionPage> {
  // UUIDv7 timestamps begin at the Unix epoch.
  const now = (options.now ?? new Date()).getTime()
  const cutoff = new Date(Math.max(0, now - getFollowerDeliveryRetentionDays() * DAY_MS))
  const profileCutoff = new Date(Math.max(0, now - getProfileShareRetentionDays() * DAY_MS))
  const prunedCutoff = new Date(Math.max(0, now - getPrunedSendNoteRetentionDays() * DAY_MS))
  // One transaction drains one shared child page. Remaining rows are the durable
  // position: always revisit the oldest terminal parents, even after a partial drain.
  const candidates = await listRetentionCandidates(
    query,
    cutoff,
    profileCutoff,
    options.batchSize + 1,
    prunedCutoff,
  )
  const page = candidates.slice(0, options.batchSize)
  if (!page.length) return { deleted: 0, hasMore: false, continuationPosition: null }
  const { deleted, childrenDeleted } = await deleteRetentionCandidates(
    query,
    cutoff,
    page,
    getDataRetentionLimits().batchSize,
  )
  // If another sweep won the entire page, let it continue instead of spinning.
  const hasMore = (deleted > 0 || childrenDeleted > 0) && deleted < candidates.length
  return { deleted, hasMore, continuationPosition: hasMore ? page.at(-1)! : null }
}
