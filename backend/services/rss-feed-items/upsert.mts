import { recomputeRssFeedItemHackerNewsFlags } from './hacker-news-flags.mts'
import { getRssFeedItemsWorkLimit } from './work-limits.mts'
import { randomUUID } from 'node:crypto'
import type { CrawledRssFeedItem } from './types.mts'
import {
  buildExistingRssFeedItemsMap,
  getRevisedStoryIds,
  getRssFeedItemsToUpsert,
  upsertRssFeedItemContent,
  upsertRssFeedItemSources,
} from './upsert-queries.mts'
import { resolveRssFeedItemWrites } from './upsert-write-locks.mts'
import { convertPreparedRssFeedItems, prepareRssFeedItemsForUpsert } from './upsert-prepare.mts'
import { beginTransaction, read } from '@data-stores/psql'
import { enqueueReconcileStoryPostRelatedUrlProjectionsBestEffort } from '@queues/story-post-related-url-projections/enqueues'
import { persistRssFeedItemCategorySnapshotReconciliations } from './category-snapshot-reconciliations.mts'
import { snapshotsForRssFeedItemRows } from './upsert-category-snapshot-reconciliations.mts'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { chunkArray } from './processing-limits.mts'
import { requestRssFeedItemClassifierRuns } from '@services/classifier-runs'
import { recordPostPublicationChange } from '@services/post-publication'
import { STORY_CLUSTERING_CLASSIFIER_SLUG } from '@voucha/types/entities/story-clustering-classifier'
import { TAGGING_CLASSIFIER_SLUG } from '@voucha/types/entities/tagging-classifier'
import { buildRssFeedItemSourceInputs } from './upsert-sources.mts'
import {
  filterInsertedUnchangedSourceRows,
  orderUpsertedRowsByInput,
  sortRssFeedItemsByIdentityId,
  unchangedUnlinkedExistingRowsWithInsertedSources,
} from './upsert-ordering.mts'
import { finishRssFeedItemUpsert, finishUnchangedRssFeedItemUpsert } from './upsert-result.mts'
import { markStoryPostRelatedUrlProjectionsForStories } from './story-post-related-url-projections.mts'
import { getExistingRssFeedItems } from './upsert-existing.mts'
/** redetectLanguage queues language detection for every item in feedItems, unchanged ones too. */
export type UpsertRssFeedItemsOptions = { redetectLanguage?: boolean }
export async function upsertRssFeedItems(
  rssFeedId: string,
  feedItems: CrawledRssFeedItem[],
  options: UpsertRssFeedItemsOptions = {},
) {
  assert(feedItems.length > 0, 400, 'feedItems is required')
  const RSS_FEED_ITEM_SQL_BATCH_SIZE = getRssFeedItemsWorkLimit('sql_batch_size')
  const [feedRow] = (
    await read(sql`/* upsertRssFeedItems:hostname */
    SELECT urls.hostname_id AS url_hostname_id,
           rss_feeds.is_enabled,
           rss_feeds.is_discoverable
    FROM rss_feeds
    JOIN urls ON urls.id = rss_feeds.rss_feed_url_id
    WHERE rss_feeds.id = ${rssFeedId}
    LIMIT 1
  `)
  ).rows
  assert(feedRow, 404, 'RSS feed not found')
  const urlHostnameId = feedRow.url_hostname_id as string
  const isEligibleTopHashtagSource = feedRow.is_enabled === true && feedRow.is_discoverable === true
  const preparedItems = await prepareRssFeedItemsForUpsert(feedItems)
  const itemsByGuid = new Map<string, (typeof preparedItems)[number]>()
  for (const item of preparedItems) itemsByGuid.set(item.feedItem.guid, item)
  const itemsWithHashes = [...itemsByGuid.values()]
  if (itemsWithHashes.length === 0) return []
  const guids: string[] = []
  const feedItemsByGuid = new Map<string, (typeof itemsWithHashes)[number]['feedItem']>()
  for (const item of itemsWithHashes) {
    guids.push(item.feedItem.guid)
    feedItemsByGuid.set(item.feedItem.guid, item.feedItem)
  }
  const existingRows = await getExistingRssFeedItems(rssFeedId, urlHostnameId, guids)
  const existingMap = buildExistingRssFeedItemsMap(existingRows)
  const replicaItemsToUpsert = await convertPreparedRssFeedItems(
    getRssFeedItemsToUpsert(itemsWithHashes, existingMap),
  )
  const replicaGuidsToUpsert = new Set<string>()
  for (const item of replicaItemsToUpsert) replicaGuidsToUpsert.add(item.feedItem.guid)
  await using txQuery = await beginTransaction()
  // The first feed lookup runs before this transaction. This unlocked recheck only narrows the
  // window for a feed deleted since. A source row inserted after a hard-delete request is still
  // drained by feed id (source pages, recovery sweep) or removed by the FK cascade.
  const activeFeed = await txQuery<{ id: string }>(sql`/* upsertRssFeedItems:activeFeed */
    SELECT id FROM rss_feeds
    WHERE id = ${rssFeedId} AND deleted_at IS NULL AND hard_delete_requested_at IS NULL
  `)
  assert(activeFeed.rows.length > 0, 404, 'RSS feed not found')
  const resolved = await resolveRssFeedItemWrites(txQuery, urlHostnameId, itemsWithHashes)
  const writerRevisionItemsByGuid = new Map<string, (typeof itemsWithHashes)[number]>()
  for (const item of itemsWithHashes) {
    const { guid } = item.feedItem
    if (replicaGuidsToUpsert.has(guid)) continue
    const id = resolved.identityIdsByGuid.get(guid)
    const currentUrlId = id ? resolved.currentUrlIdsById.get(id) : undefined
    if (currentUrlId !== undefined && currentUrlId !== item.url_id) {
      writerRevisionItemsByGuid.set(guid, item)
    }
  }
  // Only items whose URL changed after the replica read, so rarely any.
  const writerRevisionItems = await convertPreparedRssFeedItems([
    ...writerRevisionItemsByGuid.values(),
  ])
  const itemsToUpsert = [...replicaItemsToUpsert, ...writerRevisionItems]
  const orderedItemsToUpsert = sortRssFeedItemsByIdentityId(
    itemsToUpsert,
    resolved.identityIdsByGuid,
  )
  const guidsToUpsert = new Set<string>()
  for (const item of itemsToUpsert) guidsToUpsert.add(item.feedItem.guid)
  const unchangedUnlinkedExistingRows: typeof existingRows = []
  for (const row of existingRows) {
    if (!row.is_linked_to_current_feed && !guidsToUpsert.has(row.guid)) {
      unchangedUnlinkedExistingRows.push(row)
    }
  }
  const languageUnchangedRows = options.redetectLanguage
    ? existingRows.filter(row => !guidsToUpsert.has(row.guid))
    : unchangedUnlinkedExistingRows
  const unchangedUnlinkedSourceRows = buildRssFeedItemSourceInputs(
    unchangedUnlinkedExistingRows,
    feedItemsByGuid,
  )
  const identityRows: Array<{ guid: string; id: string }> = []
  for (const [guid, id] of resolved.identityIdsByGuid.entries()) identityRows.push({ guid, id })
  const rows: Awaited<ReturnType<typeof upsertRssFeedItemContent>> = []
  for (const chunk of chunkArray(orderedItemsToUpsert, RSS_FEED_ITEM_SQL_BATCH_SIZE)) {
    // eslint-disable-next-line no-await-in-loop -- sequential content chunks retain the transaction's canonical key order.
    rows.push(...(await upsertRssFeedItemContent(txQuery, identityRows, chunk)))
  }
  await recomputeRssFeedItemHackerNewsFlags(
    rows.map(row => row.id),
    { query: txQuery },
  )
  // The durable request is what the classifier sweep recovers from, so tagging and story clustering
  // never depend on a dispatcher enqueue or on a classifier's configuration resolving here.
  await requestRssFeedItemClassifierRuns(txQuery, rssFeedItemIdsOf(rows), [
    TAGGING_CLASSIFIER_SLUG,
    STORY_CLUSTERING_CLASSIFIER_SLUG,
  ])
  const changedSourceRows = buildRssFeedItemSourceInputs(rows, feedItemsByGuid)
  // ast-grep-ignore: no-three-sequential-awaits -- persist source rows before projection restart; finish restart before category snapshot writes, and admit publication follow-ups only after commit
  const insertedSourceRows = await upsertRssFeedItemSources(txQuery, rssFeedId, [
    ...unchangedUnlinkedSourceRows,
    ...changedSourceRows,
  ])
  const markedStoryPostRelatedUrlProjections = await markStoryPostRelatedUrlProjectionsForStories(
    txQuery,
    getRevisedStoryIds(rows),
  )
  await persistRssFeedItemCategorySnapshotReconciliations(
    txQuery,
    rssFeedId,
    snapshotsForRssFeedItemRows(itemsWithHashes, [
      ...rows,
      ...unchangedUnlinkedExistingRowsWithInsertedSources(
        unchangedUnlinkedExistingRows,
        insertedSourceRows,
      ),
    ]),
  )
  const notificationChangeId =
    insertedSourceRows.length > 0
      ? await recordPostPublicationChange(txQuery, {
          scope: { type: 'rss_feed', rssFeedId },
          reason: 'rss_feed_source_changed',
          impactedRssFeedItemIds: insertedSourceRows.map(row => row.rss_feed_item_id),
        })
      : randomUUID()
  await txQuery.commit()
  if (markedStoryPostRelatedUrlProjections)
    void enqueueReconcileStoryPostRelatedUrlProjectionsBestEffort()
  if (itemsToUpsert.length === 0) {
    await finishUnchangedRssFeedItemUpsert(
      isEligibleTopHashtagSource,
      existingRows,
      unchangedUnlinkedExistingRows,
      insertedSourceRows,
      notificationChangeId,
      languageUnchangedRows,
    )
    return []
  }
  const insertedUnchangedSourceRows = filterInsertedUnchangedSourceRows(
    insertedSourceRows,
    unchangedUnlinkedExistingRows,
  )
  const upsertedRows = orderUpsertedRowsByInput(itemsToUpsert, rows)
  return await finishRssFeedItemUpsert(
    isEligibleTopHashtagSource,
    itemsToUpsert,
    existingRows,
    unchangedUnlinkedExistingRows,
    insertedUnchangedSourceRows,
    upsertedRows,
    notificationChangeId,
    languageUnchangedRows,
  )
}

function rssFeedItemIdsOf(rows: Array<{ id: string }>): string[] {
  return rows.map(row => row.id)
}
