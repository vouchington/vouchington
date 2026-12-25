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
  /** `data`, without `markdown` when `is_saved_markdown_omitted`. */
  saved_data: Record<string, unknown>
  is_saved_markdown_omitted: boolean
  playback: RssFeedItemWithHash['playback']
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
  if (existing.playback !== item.playback) return true
  // Every other saved value is a key of `data`, or a column written from one. The matching hash
  // covers the body and its Markdown.
  const { body_html: _html, markdown: _markdown, ...fields } = item.feedItem
  return jsonValueChanged(existing.saved_data, fields)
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
