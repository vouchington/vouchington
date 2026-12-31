import { getBookmarksWorkLimit } from './work-limits.mts'
import { bloomValkeyClient } from '@data-stores/valkey'
import { unlinkBloomReadyThenRebuild } from '@data-stores/valkey/bloom-invalidation-retry'
import { publishBloomReadyAfterRebuild } from 'valkyries/bloom-filter'
import { enqueueCoveringBookmarkBloomBackfill } from '@queues/bloom-filters/enqueues'
import {
  entityRelationMetadatum,
  type EntityRelationMetadata,
} from '@services/entity-relations/metadata'
import { bloomFilterConfig } from '@services/bloom-filter-config'
import type { EntityRelationEntityType } from '@services/entity-relations/config'
import { normalizeKey } from '@ts-shared/utils/strings'
import onError from '@modules/on-error'
import { isUserActive } from '@services/users/is-active'
import {
  getUserBookmarkRelationCount,
  bookmarkBloomBatchesFromDb,
} from './bloom-filter-backfill.mts'
import {
  BOOKMARK_BLOOM_DEFAULT_CAPACITY,
  BOOKMARK_BLOOM_FILTER_TTL_SECONDS,
  BOOKMARK_BLOOM_READY_TTL_SECONDS,
  getBookmarkBloomFilter,
  getBookmarkBloomReadyKey,
  getBookmarkBloomRebuildTokenKey,
  getUserBookmarkRelationByTableNameOrThrow,
} from './bloom-filter-utils.mts'
export { checkBookmarkBloomCandidatesByRelations } from './bloom-filter-candidates.mts'

export function isBookmarkBloomFilterEnabled(): boolean {
  return bloomFilterConfig.fields.get('bookmarkBloomFilterEnabled') !== false
}

export function getUserBookmarkRelationsForEntityType(
  entityTypeName: EntityRelationEntityType,
): EntityRelationMetadata[] {
  return entityRelationMetadatum.filter(
    relation =>
      relation.subject_type === 'user' &&
      relation.object_type === entityTypeName &&
      relation.is_bookmark,
  )
}

export async function addBookmarkBloomEntries(
  userId: string,
  relationTableName: string,
  objectIds: string[],
): Promise<void> {
  if (objectIds.length === 0) return

  const relation = getUserBookmarkRelationByTableNameOrThrow(relationTableName)
  // Namespace entries by predicate: "{predicate}:{normalizedObjectId}"
  const items = objectIds.flatMap(id => {
    const key = normalizeKey(id)
    return key ? [`${relation.predicate}:${key}`] : []
  })
  if (items.length === 0) return

  // If the filter key doesn't exist, the add is a no-op (bloom-filter-add.lua guards both
  // live and building keys with EXISTS checks). The ready-marker check in
  // checkBookmarkBloomCandidatesByRelations gates read-side usage until backfill completes
  // and sets the marker; any items missed during the cold window are recovered by the next rebuild.
  const filter = getBookmarkBloomFilter(userId)
  try {
    await filter.addOrThrow(items)
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    // A ready marker left up would show the bookmarked item as not bookmarked.
    await unlinkBloomReadyThenRebuild({
      readyKey: getBookmarkBloomReadyKey(userId, relationTableName),
      tokenKey: getBookmarkBloomRebuildTokenKey(userId),
      enqueueCoveringRebuild: () => enqueueCoveringBookmarkBloomBackfill({ userId }),
      onError,
    })
  }
}

// Idempotent: rebuildFromStream replaces any pre-existing `:building` key before streaming a fresh
// one, then atomically RENAMEs it over the live key, so a retried backfill converges. Backfills of
// one user must not overlap, since they share that key: the queue's ordering key serializes them.
export async function backfillUserBookmarkBloomFilter(userId: string): Promise<void> {
  const BOOKMARK_BLOOM_BATCH_SIZE = getBookmarksWorkLimit('bloom_batch_size')
  // A backfill enqueued after finishUserDeletion's enqueue outranks the delete job under the
  // shared `bookmark:{userId}` ordering key (glide-mq ordering sequences jobs, it does not cancel
  // ones already queued) and would otherwise rebuild the filter for a deleted user. Clean up any
  // residue left by a lost/failed delete job rather than bare-returning.
  if (!(await isUserActive(userId))) {
    await deleteUserBookmarkBloomFilter(userId)
    return
  }

  const allRelations = entityRelationMetadatum.filter(
    r => r.subject_type === 'user' && r.is_bookmark && r.predicate !== 'read',
  )

  // Count all relations in parallel for capacity planning
  const counts = await Promise.all(
    allRelations.map(relation => getUserBookmarkRelationCount(userId, relation)),
  )
  const totalCount = counts.reduce((sum, c) => sum + c, 0)
  // 2× total count to reduce rebuild frequency as new bookmarks are added; +1 to avoid capacity=0
  // BOOKMARK_BLOOM_DEFAULT_CAPACITY provides a floor so new users don't get under-provisioned filters
  const capacity = Math.max(BOOKMARK_BLOOM_DEFAULT_CAPACITY, 2 * totalCount + 1)

  async function* allRelationsStream() {
    for (const relation of allRelations) {
      yield* bookmarkBloomBatchesFromDb(userId, relation, BOOKMARK_BLOOM_BATCH_SIZE)
    }
  }

  const filter = getBookmarkBloomFilter(userId)
  // After a successful rebuild, mark each relation ready via deterministic separate keys.
  // Using separate Valkey keys avoids the bloom filter false-positive risk for the ready signal.
  const readyKeys = allRelations.map(relation =>
    getBookmarkBloomReadyKey(userId, relation.table_name),
  )
  await publishBloomReadyAfterRebuild({
    client: bloomValkeyClient,
    tokenKey: getBookmarkBloomRebuildTokenKey(userId),
    readyKeys,
    value: '1',
    ttlSeconds: BOOKMARK_BLOOM_READY_TTL_SECONDS,
    requestRebuild: () => enqueueCoveringBookmarkBloomBackfill({ userId }),
    rebuild: async () => {
      await filter.rebuildFromStream(allRelationsStream(), capacity)
      // Refresh the live filter key's TTL on every successful backfill so an actively-maintained
      // filter never expires; a filter that stops being backfilled (e.g. its user was deleted)
      // self-expires within BOOKMARK_BLOOM_FILTER_TTL_SECONDS instead of leaking Valkey memory
      // forever. See the constant's comment in bloom-filter-utils.mts for the safety rationale.
      try {
        await bloomValkeyClient.expire(filter.getKey(), BOOKMARK_BLOOM_FILTER_TTL_SECONDS)
      } catch (err) {
        // rebuildFromStream already atomically RENAMEd the live filter key into place; if this
        // fails, that key is left with no TTL. Delete it so reads degrade to the normal
        // "filter absent" fallback (PostgreSQL + re-enqueued backfill) instead.
        /* v8 ignore start -- Valkey remains real in tests; forced client failures would destabilize shared test state. */
        await filter.deleteWithAdditionalKeys(readyKeys).catch(onError)
        throw err
        /* v8 ignore stop */
      }
    },
  })
}

// Idempotent: UNLINK on an already-absent key is a no-op, so calling this multiple times
// (retries, or a delayed manual replay after the user is already fully deleted) is safe.
export async function deleteUserBookmarkBloomFilter(userId: string): Promise<void> {
  const allRelations = entityRelationMetadatum.filter(
    r => r.subject_type === 'user' && r.is_bookmark && r.predicate !== 'read',
  )
  const readyKeys = allRelations.map(r => getBookmarkBloomReadyKey(userId, r.table_name))
  const filter = getBookmarkBloomFilter(userId)
  // Delete filter, ready keys and rebuild token in a single UNLINK call (1 roundtrip).
  await filter.deleteWithAdditionalKeys([...readyKeys, getBookmarkBloomRebuildTokenKey(userId)])
}
