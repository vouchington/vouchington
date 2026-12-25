import { resolveEnclosureMediaTypes } from './enclosure-media-types.mts'
import type { PreparedRssFeedItem, RssFeedItemWithHash } from './upsert-prepare.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { buildUpsertRssFeedItemsQuery } from './upsert-content-query.mts'
import { buildRssFeedItemSourcesQuery, type RssFeedItemSourceInput } from './upsert-sources.mts'

export type ExistingRssFeedItemRow = {
  id: string
  guid: string
  url_id: string
  source_sha256: Buffer | null
  /** `data`, or null when the saved source hash matches a crawled one. */
  changed_source_data: unknown
  media_star_rating: unknown
  media_statistics: unknown
  chapters_url: string | null
  chapters_type: string | null
  iso_date: string | null
  pub_date: string | null
  player_url: string | null
  media_type: string | null
  playback: RssFeedItemWithHash['playback']
  enclosure_url: string | null
  enclosure_type: string | null
  video_id: string | null
  video_platform: string | null
  has_embedding: boolean
  is_linked_to_current_feed: boolean
  has_eligible_source: boolean
  published_at: Date
}

export type UpsertedRssFeedItemRow = {
  id: string
  guid: string
  url_id: string
  story_id: string | null
  has_embedding: boolean
  published_at: Date
}

/** `previous_url_id` is the URL of the active row this write replaced, null for inserts and revivals. */
type UpsertedRssFeedItemContentRow = Omit<UpsertedRssFeedItemRow, 'guid'> & {
  previous_url_id: string | null
}

export function buildExistingRssFeedItemsMap(rows: ExistingRssFeedItemRow[]) {
  return new Map(rows.map(row => [row.guid, row]))
}

export function getRssFeedItemsToUpsert(
  itemsWithHashes: PreparedRssFeedItem[],
  existingMap: ReturnType<typeof buildExistingRssFeedItemsMap>,
): PreparedRssFeedItem[] {
  const uniqueItems = new Map<string, PreparedRssFeedItem>()
  for (const item of itemsWithHashes) uniqueItems.set(item.feedItem.guid, item)
  const itemsToUpsert: PreparedRssFeedItem[] = []
  for (const item of uniqueItems.values()) {
    if (rssFeedItemNeedsUpsert(item, existingMap)) itemsToUpsert.push(item)
  }
  return itemsToUpsert
}

function rssFeedItemNeedsUpsert(
  item: PreparedRssFeedItem,
  existingMap: ReturnType<typeof buildExistingRssFeedItemsMap>,
): boolean {
  const existing = existingMap.get(item.feedItem.guid)
  if (!existing) return true
  if (!existing.source_sha256?.equals(item.source_sha256)) return true
  if (existing.url_id !== item.url_id) return true
  if (jsonValueChanged(existing.media_star_rating, item.feedItem['media:starRating'])) return true
  if (jsonValueChanged(existing.media_statistics, item.feedItem['media:statistics'])) return true
  if (nullableStringChanged(existing.chapters_url, item.feedItem.chapters_url)) return true
  if (nullableStringChanged(existing.chapters_type, item.feedItem.chapters_type)) return true
  if (nullableStringChanged(existing.iso_date, item.feedItem.isoDate)) return true
  if (nullableStringChanged(existing.pub_date, item.feedItem.pubDate)) return true
  if (nullableStringChanged(existing.player_url, item.feedItem.player_url)) return true
  if (existing.media_type !== (item.feedItem.media_type ?? 'article')) return true
  if (existing.playback !== item.playback) return true
  if (nullableStringChanged(existing.enclosure_url, item.feedItem.enclosure_url)) return true
  if (nullableStringChanged(existing.enclosure_type, item.feedItem.enclosure_type)) return true
  if (nullableStringChanged(existing.video_id, item.feedItem.video_id)) return true
  return nullableStringChanged(existing.video_platform, item.feedItem.video_platform)
}

function nullableStringChanged(previous: string | null, next: string | undefined) {
  return previous !== (next ?? null)
}

export function jsonValueChanged(previous: unknown, next: unknown) {
  return JSON.stringify(canonicalJson(previous)) !== JSON.stringify(canonicalJson(next))
}

function canonicalJson(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (Array.isArray(value)) {
    const canonical: unknown[] = []
    for (const entry of value) canonical.push(canonicalJson(entry))
    return canonical
  }
  if (typeof value !== 'object') return value
  const entries: Array<[string, unknown]> = []
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry !== undefined) entries.push([key, canonicalJson(entry)])
  }
  entries.sort(compareCanonicalJsonKeys)
  return Object.fromEntries(entries)
}

function compareCanonicalJsonKeys(left: [string, unknown], right: [string, unknown]): number {
  return left[0].localeCompare(right[0])
}

export async function upsertRssFeedItemContent(
  txQuery: TransactionQuery,
  identityRows: Array<{ id: string; guid: string }>,
  itemsToUpsert: RssFeedItemWithHash[],
) {
  const identityIdsByGuid = new Map<string, string>()
  const identityGuidsById = new Map<string, string>()
  for (const row of identityRows) {
    identityIdsByGuid.set(row.guid, row.id)
    identityGuidsById.set(row.id, row.guid)
  }
  const mediaTypeIds = await resolveEnclosureMediaTypes(itemsToUpsert, txQuery)
  const query = buildUpsertRssFeedItemsQuery(identityIdsByGuid, itemsToUpsert, mediaTypeIds)
  const { rows } = await txQuery<UpsertedRssFeedItemContentRow>(query.text, query.values)
  const upserted: Array<UpsertedRssFeedItemContentRow & { guid: string }> = []
  for (const row of rows) upserted.push({ ...row, guid: identityGuidsById.get(row.id)! })
  return upserted
}

export function getRevisedStoryIds(
  upsertedRows: Array<
    Pick<UpsertedRssFeedItemContentRow, 'url_id' | 'story_id' | 'previous_url_id'>
  >,
): string[] {
  const storyIds: string[] = []
  for (const row of upsertedRows) {
    if (row.previous_url_id !== row.url_id && row.story_id) storyIds.push(row.story_id)
  }
  return storyIds
}

export async function upsertRssFeedItemSources(
  txQuery: TransactionQuery,
  rssFeedId: string,
  rows: RssFeedItemSourceInput[],
) {
  if (rows.length === 0) return []
  const sourceQuery = buildRssFeedItemSourcesQuery(rssFeedId, rows)
  const { rows: insertedRows } = await txQuery<{ rss_feed_item_id: string }>(
    sourceQuery.text,
    sourceQuery.values,
  )
  return insertedRows
}
