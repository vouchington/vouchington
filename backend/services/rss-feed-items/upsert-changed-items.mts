import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { chunkArray } from './processing-limits.mts'
import { getExistingRssFeedItems } from './upsert-existing.mts'
import {
  convertPreparedRssFeedItems,
  type PreparedRssFeedItem,
  type RssFeedItemWithHash,
} from './upsert-prepare.mts'
import {
  buildExistingRssFeedItemsMap,
  getRssFeedItemsToUpsert,
  jsonValueChanged,
  type ExistingRssFeedItemRow,
} from './upsert-queries.mts'
import { getRssFeedItemsWorkLimit } from './work-limits.mts'

/** Reads the saved rows of the crawled items and returns, converted, the items to write. */
export async function readRssFeedItemsToWrite(
  rssFeedId: string,
  urlHostnameId: string,
  items: PreparedRssFeedItem[],
) {
  const guids: string[] = []
  const crawledSourceHashes: Buffer[] = []
  for (const item of items) {
    guids.push(item.feedItem.guid)
    crawledSourceHashes.push(item.source_sha256)
  }
  const existingRows = await getExistingRssFeedItems(
    rssFeedId,
    urlHostnameId,
    guids,
    crawledSourceHashes,
  )
  const existingMap = buildExistingRssFeedItemsMap(existingRows)
  const converted = await convertPreparedRssFeedItems(getRssFeedItemsToUpsert(items, existingMap))
  const replicaItemsToUpsert = await saveUnchangedRssFeedItemSourceHashes(converted, existingMap)
  return { existingRows, replicaItemsToUpsert }
}

/**
 * A feed whose HTML changes on every request misses the source hash skip although nothing that is
 * saved changed. Such an item gets only its new hash, so the next crawl can skip it, and is then
 * handled like any other unchanged item: a missing source link is added and a requested language
 * check is queued. The crawl queues a missing embedding only if the link was missing or it writes
 * nothing; the scheduled embedding sweeps find the rest by themselves. Returns the items
 * that still have to be written.
 */
async function saveUnchangedRssFeedItemSourceHashes(
  items: RssFeedItemWithHash[],
  existingMap: ReadonlyMap<string, ExistingRssFeedItemRow>,
): Promise<RssFeedItemWithHash[]> {
  const changed: RssFeedItemWithHash[] = []
  const unchanged: Array<{ saved: ExistingRssFeedItemRow; source_sha256: Buffer }> = []
  for (const item of items) {
    const saved = existingMap.get(item.feedItem.guid)
    if (saved && hasSameSavedValues(item, saved)) {
      unchanged.push({ saved, source_sha256: item.source_sha256 })
    } else {
      changed.push(item)
    }
  }
  // Ascending ids, the order the content upsert locks rows in.
  const ordered = unchanged.toSorted((left, right) => left.saved.id.localeCompare(right.saved.id))
  for (const chunk of chunkArray(ordered, getRssFeedItemsWorkLimit('sql_batch_size'))) {
    // eslint-disable-next-line no-await-in-loop -- Sequential chunks limit write pressure.
    await write(sql`/* upsertRssFeedItems:sourceHashes */
      UPDATE rss_feed_items AS item
      SET source_sha256 = input.source_sha256
      FROM unnest(
        ${chunk.map(row => row.saved.id)}::uuid[],
        ${chunk.map(row => row.saved.source_sha256)}::bytea[],
        ${chunk.map(row => row.source_sha256)}::bytea[]
      ) AS input(id, saved_sha256, source_sha256)
      WHERE item.id = input.id
        -- A writer that changed the row since it was read keeps its own hash.
        AND item.source_sha256 IS NOT DISTINCT FROM input.saved_sha256
        AND item.deleted_at IS NULL
    `)
  }
  return changed
}

/** `url_id` and `playback` are the saved columns that do not come from `data`. */
function hasSameSavedValues(item: RssFeedItemWithHash, saved: ExistingRssFeedItemRow): boolean {
  return (
    !saved.is_saved_markdown_omitted &&
    saved.url_id === item.url_id &&
    saved.playback === item.playback &&
    !jsonValueChanged(saved.saved_data, item.feedItem)
  )
}
