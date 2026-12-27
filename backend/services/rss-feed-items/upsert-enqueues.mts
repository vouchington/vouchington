import { getRssFeedItemsWorkLimit } from './work-limits.mts'
import { enqueueBulkCreateRssFeedItemEmbeddings } from '@queues/gemini-embeddings/enqueues'
import { enqueueBulkAutotaggerRssFeedItems } from '@queues/ai-agents/enqueues/autotagger'
import { enqueueRssFeedItemsLanguageDetection } from '@queues/content-analysis/enqueues'
import { getLanguageDetectionWorkLimit } from '@services/language-detection/work-limits'
import { normalizeKey } from '@ts-shared/utils/strings'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { invalidate } from '@services/entity-cache'
import { enqueueBulkReconcileRssFeedItemNotifications } from '@queues/notifications/enqueues'
import { enqueueReconcileRssFeedItemCategorySnapshots } from '@queues/rss-feed-maintenance/enqueues/item-categories'
import type { RssFeedItemWithHash } from './upsert-prepare.mts'
import type { ExistingRssFeedItemRow, UpsertedRssFeedItemRow } from './upsert-queries.mts'
import { chunkArray } from './processing-limits.mts'
import onError from '@modules/on-error'

type RssFeedItemEnqueueRow = Pick<
  ExistingRssFeedItemRow | UpsertedRssFeedItemRow,
  'id' | 'guid' | 'has_embedding'
>

type PostUpsertEnqueueOptions = {
  existingRowsForFanout?: RssFeedItemEnqueueRow[]
  languageDetectionRows?: RssFeedItemEnqueueRow[]
}

export const enqueueMissingRssFeedItemEmbeddings = async (
  rows: Array<Pick<RssFeedItemEnqueueRow, 'id' | 'has_embedding'>>,
) => {
  const itemsMissingEmbeddings = rows.filter(row => !row.has_embedding)
  if (itemsMissingEmbeddings.length === 0) return

  await enqueueBulkCreateRssFeedItemEmbeddingsInChunks(
    itemsMissingEmbeddings.map(row => ({ rss_feed_item_id: row.id })),
  )
}

export async function enqueueRssFeedItemCategorySnapshotReconciliationBestEffort(): Promise<void> {
  try {
    await enqueueReconcileRssFeedItemCategorySnapshots()
  } catch {
    // createEnqueueFunction reports terminal rejection; the durable row is schedule-replayed.
  }
}

/** Exposes admission of the detached language jobs without delaying the row-returning caller. */
const enqueueRssFeedItemPostUpsertJobsWithCompletion = async (
  itemsToUpsert: RssFeedItemWithHash[],
  existingRows: RssFeedItemEnqueueRow[],
  upsertedRows: UpsertedRssFeedItemRow[],
  notificationChangeId: string,
  options: PostUpsertEnqueueOptions = {},
) => {
  const allRowsWithGuids = mergeRssFeedItemRows(itemsToUpsert, existingRows, upsertedRows)
  const fanoutRowsWithGuids = mergeRssFeedItemRows(
    itemsToUpsert,
    options.existingRowsForFanout ?? existingRows,
    upsertedRows,
  )
  void addEntityBloomKeys(
    'rss_feed_items',
    fanoutRowsWithGuids.map(row => normalizeKey(row.id)),
  )
  await Promise.all([
    enqueueEmbeddingsAndAutotagger(fanoutRowsWithGuids),
    invalidateRssFeedItemsInChunks(fanoutRowsWithGuids.map(row => row.id)),
    enqueueRssFeedItemNotificationReconciliationInChunks(
      fanoutRowsWithGuids.map(row => row.id),
      notificationChangeId,
    ),
  ])
  const languageDetectionEnqueue = enqueueRssFeedItemLanguageDetection(
    options.languageDetectionRows ?? upsertedRows,
  )

  return {
    rows: allRowsWithGuids.map(row => ({ id: row.id, has_embedding: row.has_embedding })),
    languageDetectionEnqueue,
  }
}

export const enqueueRssFeedItemPostUpsertJobs = async (
  itemsToUpsert: RssFeedItemWithHash[],
  existingRows: RssFeedItemEnqueueRow[],
  upsertedRows: UpsertedRssFeedItemRow[],
  notificationChangeId: string,
  options: PostUpsertEnqueueOptions = {},
) => {
  const { rows } = await enqueueRssFeedItemPostUpsertJobsWithCompletion(
    itemsToUpsert,
    existingRows,
    upsertedRows,
    notificationChangeId,
    options,
  )
  return rows
}

function mergeRssFeedItemRows(
  itemsToUpsert: RssFeedItemWithHash[],
  existingRows: RssFeedItemEnqueueRow[],
  upsertedRows: UpsertedRssFeedItemRow[],
) {
  const upsertedGuids = new Set(itemsToUpsert.map(item => item.feedItem.guid))
  const unchangedRows = existingRows.flatMap(row =>
    upsertedGuids.has(row.guid)
      ? []
      : [{ id: row.id, guid: row.guid, has_embedding: row.has_embedding }],
  )

  return [...unchangedRows, ...upsertedRows]
}

async function enqueueEmbeddingsAndAutotagger(rows: RssFeedItemEnqueueRow[]) {
  const itemsMissingEmbeddings = rows.filter(row => !row.has_embedding)
  if (itemsMissingEmbeddings.length === 0) return

  const jobs = itemsMissingEmbeddings.map(row => ({ rss_feed_item_id: row.id }))
  await Promise.all([
    enqueueBulkCreateRssFeedItemEmbeddingsInChunks(jobs),
    enqueueBulkAutotaggerRssFeedItemsInChunks(jobs),
  ])
}

async function enqueueBulkCreateRssFeedItemEmbeddingsInChunks(
  jobs: Array<{ rss_feed_item_id: string }>,
) {
  await enqueueChunks(jobs, enqueueBulkCreateRssFeedItemEmbeddings)
}

async function enqueueBulkAutotaggerRssFeedItemsInChunks(
  jobs: Array<{ rss_feed_item_id: string }>,
) {
  await enqueueChunks(jobs, enqueueBulkAutotaggerRssFeedItems)
}

async function enqueueRssFeedItemNotificationReconciliationInChunks(
  rssFeedItemIds: string[],
  notificationChangeId: string,
) {
  await enqueueChunks(rssFeedItemIds, async chunk => {
    await enqueueBulkReconcileRssFeedItemNotifications(chunk, notificationChangeId)
  })
}

async function invalidateRssFeedItemsInChunks(rssFeedItemIds: string[]) {
  await enqueueChunks(rssFeedItemIds, async chunk => invalidate.rss_feed_items(...chunk))
}

export async function enqueueRssFeedItemLanguageDetection(rows: RssFeedItemEnqueueRow[]) {
  const batches = chunkArray(
    rows.map(row => row.id),
    getLanguageDetectionWorkLimit('rss_import_batch_size'),
  )
  await enqueueChunks(batches, enqueueRssFeedItemsLanguageDetection)
}

async function enqueueChunks<T>(items: T[], enqueue: (chunk: T[]) => unknown) {
  const RSS_FEED_ITEM_ENQUEUE_BATCH_SIZE = getRssFeedItemsWorkLimit('enqueue_batch_size')
  for (const chunk of chunkArray(items, RSS_FEED_ITEM_ENQUEUE_BATCH_SIZE)) {
    try {
      // eslint-disable-next-line no-await-in-loop -- Sequential chunks limit queue fanout pressure.
      await enqueue(chunk)
    } catch (err) {
      onError(toError(err))
    }
  }
}

function toError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error), { cause: error })
}
