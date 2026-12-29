import { readFileSync } from 'node:fs'
import { getOauthXWorkLimit } from './work-limits.mts'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'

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
const syncOwnerExistsSql = readFileSync(new URL('./sync-owner-exists.sql', import.meta.url), 'utf8')

export async function persistXFriendPage(
  xAccountId: string,
  userId: string,
  friendIds: string[],
  syncStartTime: string,
  options?: { query?: TransactionQuery },
): Promise<boolean> {
  const FRIEND_MUTATION_BATCH_SIZE = getOauthXWorkLimit('friend_mutation_batch_size')
  const sortedFriendIds = [...new Set(friendIds)].toSorted()
  for (let offset = 0; offset < sortedFriendIds.length; offset += FRIEND_MUTATION_BATCH_SIZE) {
    const batch = sortedFriendIds.slice(offset, offset + FRIEND_MUTATION_BATCH_SIZE)
    // oxlint-disable-next-line no-await-in-loop -- each bounded chunk commits before the next.
    const persisted = await persistXFriendBatch(xAccountId, userId, batch, syncStartTime, options)
    if (!persisted) return false
  }
  return true
}

/**
 * Deletes stale edges for at most one run's batch cap. Returns the last deleted friend id (the
 * position the follow-up run resumes after) when it must continue, or null when cleanup is done.
 */
export async function finalizeXFriendSync(
  xAccountId: string,
  userId: string,
  syncStartTime: string,
  after = '',
  options?: { query?: TransactionQuery },
): Promise<string | null> {
  const batchSize = getOauthXWorkLimit('friend_mutation_batch_size')
  const maxBatches = getOauthXWorkLimit('max_finalize_batches_per_run')
  let lastFinalizedKey = after
  for (let batch = 0; batch < maxBatches; batch++) {
    // oxlint-disable-next-line no-await-in-loop -- each bounded candidate page follows the previous commit.
    const page = await getStaleXFriendIds(
      xAccountId,
      syncStartTime,
      batchSize,
      lastFinalizedKey,
      options,
    )
    lastFinalizedKey = page.nextCursor
    const staleFriendIds = page.ids
    if (staleFriendIds.length === 0) {
      // oxlint-disable-next-line no-await-in-loop -- completion follows the final bounded candidate read.
      await markXFriendSyncComplete(xAccountId, userId, syncStartTime, options)
      return null
    }
    // oxlint-disable-next-line no-await-in-loop -- each page commits before the next.
    const deleted = await deleteXFriendBatch(
      xAccountId,
      userId,
      syncStartTime,
      staleFriendIds,
      options,
    )
    if (!deleted) return null
  }
  return lastFinalizedKey
}

async function persistXFriendBatch(
  xAccountId: string,
  userId: string,
  friendIds: string[],
  syncStartTime: string,
  options?: { query?: TransactionQuery },
): Promise<boolean> {
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  const owner = await xSyncOwnerExists(transaction, xAccountId, userId, syncStartTime)
  if (!owner) return false

  await transaction(persistFriendBatchSql, [xAccountId, friendIds, syncStartTime, userId])
  await owned?.commit()
  return true
}

async function getStaleXFriendIds(
  xAccountId: string,
  syncStartTime: string,
  batchSize: number,
  after: string,
  options?: { query?: TransactionQuery },
): Promise<{ ids: string[]; nextCursor: string }> {
  const { rows } = await write(
    staleFriendIdsSql,
    [xAccountId, syncStartTime, batchSize, after],
    options,
  )
  const ids = rows.map(row => (row as { x_friend_id: string }).x_friend_id)
  return { ids, nextCursor: ids.at(-1) ?? after }
}

async function deleteXFriendBatch(
  xAccountId: string,
  userId: string,
  syncStartTime: string,
  friendIds: string[],
  options?: { query?: TransactionQuery },
): Promise<boolean> {
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  const owner = await xSyncOwnerExists(transaction, xAccountId, userId, syncStartTime)
  if (!owner) return false

  await transaction(deleteFriendBatchSql, [xAccountId, friendIds, syncStartTime, userId])
  await owned?.commit()
  return true
}

async function markXFriendSyncComplete(
  xAccountId: string,
  userId: string,
  syncStartTime: string,
  options?: { query?: TransactionQuery },
): Promise<boolean> {
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  const owner = await xSyncOwnerExists(transaction, xAccountId, userId, syncStartTime)
  if (!owner) return false

  await transaction(completeFriendSyncSql, [xAccountId, userId, syncStartTime])
  await owned?.commit()
  return true
}

async function xSyncOwnerExists(
  query: TransactionQuery,
  xAccountId: string,
  userId: string,
  syncStartTime: string,
): Promise<boolean> {
  const { rows } = await query(syncOwnerExistsSql, [xAccountId, userId, syncStartTime])
  return rows.length > 0
}
