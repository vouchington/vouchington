import { readFileSync } from 'node:fs'
import { getOauthFacebookWorkLimit } from './work-limits.mts'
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

export async function persistFacebookFriendPage(
  facebookAccountId: string,
  userId: string,
  friendIds: string[],
  syncStartTime: string,
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const FRIEND_MUTATION_BATCH_SIZE = getOauthFacebookWorkLimit('friend_mutation_batch_size')
  const sortedFriendIds = [...new Set(friendIds)].toSorted()
  for (let offset = 0; offset < sortedFriendIds.length; offset += FRIEND_MUTATION_BATCH_SIZE) {
    const batch = sortedFriendIds.slice(offset, offset + FRIEND_MUTATION_BATCH_SIZE)
    // oxlint-disable-next-line no-await-in-loop -- each bounded chunk commits before the next.
    const persisted = await persistFacebookFriendBatch(
      facebookAccountId,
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
export async function finalizeFacebookFriendSync(
  facebookAccountId: string,
  userId: string,
  syncStartTime: string,
  after = '',
  options?: { query?: QueryExecutor },
): Promise<string | null> {
  const batchSize = getOauthFacebookWorkLimit('friend_mutation_batch_size')
  const maxBatches = getOauthFacebookWorkLimit('max_finalize_batches_per_run')
  let lastFinalizedKey = after
  for (let batch = 0; batch < maxBatches; batch++) {
    // oxlint-disable-next-line no-await-in-loop -- each bounded candidate page follows the previous commit.
    const page = await getStaleFacebookFriendIds(
      facebookAccountId,
      syncStartTime,
      batchSize,
      lastFinalizedKey,
      options,
    )
    lastFinalizedKey = page.nextCursor
    const staleFriendIds = page.ids
    if (staleFriendIds.length === 0) {
      // oxlint-disable-next-line no-await-in-loop -- completion follows the final bounded candidate read.
      await markFacebookFriendSyncComplete(facebookAccountId, userId, syncStartTime, options)
      return null
    }
    // oxlint-disable-next-line no-await-in-loop -- each page commits before the next.
    const deleted = await deleteFacebookFriendBatch(
      facebookAccountId,
      userId,
      syncStartTime,
      staleFriendIds,
      options,
    )
    if (!deleted) return null
  }
  return lastFinalizedKey
}

async function persistFacebookFriendBatch(
  facebookAccountId: string,
  userId: string,
  friendIds: string[],
  syncStartTime: string,
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const { rowCount } = await write(
    persistFriendBatchSql,
    [facebookAccountId, friendIds, syncStartTime, userId],
    options,
  )
  return (rowCount ?? 0) > 0
}

async function getStaleFacebookFriendIds(
  facebookAccountId: string,
  syncStartTime: string,
  batchSize: number,
  after: string,
  options?: { query?: QueryExecutor },
): Promise<{ ids: string[]; nextCursor: string }> {
  const { rows } = await write(
    staleFriendIdsSql,
    [facebookAccountId, syncStartTime, batchSize, after],
    options,
  )
  const ids = rows.map(row => (row as { facebook_friend_id: string }).facebook_friend_id)
  return { ids, nextCursor: ids.at(-1) ?? after }
}

async function deleteFacebookFriendBatch(
  facebookAccountId: string,
  userId: string,
  syncStartTime: string,
  friendIds: string[],
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const { rowCount } = await write(
    deleteFriendBatchSql,
    [facebookAccountId, friendIds, syncStartTime, userId],
    options,
  )
  return (rowCount ?? 0) > 0
}

async function markFacebookFriendSyncComplete(
  facebookAccountId: string,
  userId: string,
  syncStartTime: string,
  options?: { query?: QueryExecutor },
): Promise<boolean> {
  const { rowCount } = await write(
    completeFriendSyncSql,
    [facebookAccountId, userId, syncStartTime],
    options,
  )
  return (rowCount ?? 0) > 0
}
