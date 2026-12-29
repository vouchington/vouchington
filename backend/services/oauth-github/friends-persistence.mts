import { readFileSync } from 'node:fs'
import { getOauthGithubWorkLimit } from './work-limits.mts'
import { write, type QueryExecutor } from '@data-stores/psql'

const persistFriendBatchSql = readFileSync(
  new URL('./persist-friend-batch.sql', import.meta.url),
  'utf8',
)
const staleFriendIdsSql = readFileSync(new URL('./stale-friend-ids.sql', import.meta.url), 'utf8')
const deleteFriendBatchSql = readFileSync(
  new URL('./delete-friend-batch.sql', import.meta.url),
  'utf8',
)
const completeFriendSyncSql = readFileSync(
  new URL('./complete-friend-sync.sql', import.meta.url),
  'utf8',
)

export async function persistGithubFriendPage(
  githubAccountId: string,
  userId: string,
  friendIds: string[],
  syncStartTime: string,
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const FRIEND_MUTATION_BATCH_SIZE = getOauthGithubWorkLimit('friend_mutation_batch_size')
  const sortedFriendIds = [...new Set(friendIds)].toSorted()
  for (let offset = 0; offset < sortedFriendIds.length; offset += FRIEND_MUTATION_BATCH_SIZE) {
    const batch = sortedFriendIds.slice(offset, offset + FRIEND_MUTATION_BATCH_SIZE)
    // oxlint-disable-next-line no-await-in-loop -- each bounded chunk commits before the next.
    const persisted = await persistGithubFriendBatch(
      githubAccountId,
      userId,
      batch,
      syncStartTime,
      options,
    )
    if (!persisted) return false
  }
  return true
}

/**
 * Deletes stale edges for at most one run's batch cap. Returns the last deleted friend id (the
 * position the follow-up run resumes after) when it must continue, or null when cleanup is done.
 */
export async function finalizeGithubFriendSync(
  githubAccountId: string,
  userId: string,
  syncStartTime: string,
  options?: {
    query?: QueryExecutor
    after?: string
    onStaleFriendPage?: (friendIds: string[]) => void
  },
): Promise<string | null> {
  const batchSize = getOauthGithubWorkLimit('friend_mutation_batch_size')
  const maxBatches = getOauthGithubWorkLimit('max_finalize_batches_per_run')
  let lastFinalizedKey = options?.after ?? ''
  for (let batch = 0; batch < maxBatches; batch++) {
    // oxlint-disable-next-line no-await-in-loop -- each bounded candidate page follows the previous commit.
    const page = await getStaleGithubFriendIds(
      githubAccountId,
      syncStartTime,
      batchSize,
      lastFinalizedKey,
      options,
    )
    lastFinalizedKey = page.nextCursor
    const staleFriendIds = page.ids
    options?.onStaleFriendPage?.(staleFriendIds)
    if (staleFriendIds.length === 0) {
      // oxlint-disable-next-line no-await-in-loop -- completion follows the final bounded candidate read.
      await markGithubFriendSyncComplete(githubAccountId, userId, syncStartTime, options)
      return null
    }
    // oxlint-disable-next-line no-await-in-loop -- each page commits before the next.
    const deleted = await deleteGithubFriendBatch(
      githubAccountId,
      userId,
      syncStartTime,
      staleFriendIds,
      options,
    )
    if (!deleted) return null
  }
  return lastFinalizedKey
}

async function persistGithubFriendBatch(
  githubAccountId: string,
  userId: string,
  friendIds: string[],
  syncStartTime: string,
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const { rowCount } = await write(
    persistFriendBatchSql,
    [githubAccountId, friendIds, syncStartTime, userId],
    options,
  )
  return (rowCount ?? 0) > 0
}

async function getStaleGithubFriendIds(
  githubAccountId: string,
  syncStartTime: string,
  batchSize: number,
  after: string,
  options?: { query?: QueryExecutor },
): Promise<{ ids: string[]; nextCursor: string }> {
  const { rows } = await write(
    staleFriendIdsSql,
    [githubAccountId, syncStartTime, batchSize, after],
    options,
  )
  const ids = rows.map(row => (row as { github_friend_id: string }).github_friend_id)
  return { ids, nextCursor: ids.at(-1) ?? after }
}

async function deleteGithubFriendBatch(
  githubAccountId: string,
  userId: string,
  syncStartTime: string,
  friendIds: string[],
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const { rowCount } = await write(
    deleteFriendBatchSql,
    [githubAccountId, friendIds, syncStartTime, userId],
    options,
  )
  return (rowCount ?? 0) > 0
}

async function markGithubFriendSyncComplete(
  githubAccountId: string,
  userId: string,
  syncStartTime: string,
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const { rowCount } = await write(
    completeFriendSyncSql,
    [githubAccountId, userId, syncStartTime],
    options,
  )
  return (rowCount ?? 0) > 0
}
