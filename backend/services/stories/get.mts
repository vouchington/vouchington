import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { Story } from './types.mts'

export async function isStoryItem(storyId: string, itemId: string): Promise<boolean> {
  const { rows } = await read(
    sql`/* isStoryItem */
    SELECT id
    FROM rss_feed_items
    WHERE id = ${itemId}
      AND story_id = ${storyId}
      AND deleted_at IS NULL
  `,
  )
  return rows.length > 0
}

export async function getStoriesByIdBatch(
  ids: string[],
  options: QueryOptions = {},
): Promise<Array<Story | null>> {
  if (ids.length === 0) return []

  const { rows } = await read(
    sql`/* getStoriesByIdBatch */
    SELECT
      s.id,
      s.title,
      s.cluster_reason,
      s.published_at,
      s.official_rss_feed_item_id,
      s.official_locked_at,
      uuid_extract_timestamp(s.id) AS created_at,
      s.updated_at,
      s.deleted_at,
      input.ord
    FROM UNNEST(${ids}::uuid[]) WITH ORDINALITY AS input(id, ord)
    JOIN stories s ON s.id = input.id AND s.deleted_at IS NULL
    ORDER BY input.ord
  `,
    options,
  )

  const byId = new Map<string, Story>()
  for (const row of rows) {
    const { ord: _ord, ...story } = row as Story & { ord: number }
    byId.set(story.id, story)
  }
  return ids.map(id => byId.get(id) ?? null)
}

// Members can be assigned on either side of the story ID. Probe the active
// (story_id, id) index in the same snapshot, using the story ID only as a
// fallback for a side with no members.
export function activeStoryItemsFrom(storyId: string) {
  return sql`
    FROM rss_feed_items rfi
    WHERE rfi.story_id = ${storyId}
      AND rfi.deleted_at IS NULL
      AND rfi.id BETWEEN COALESCE((
        SELECT older.id FROM rss_feed_items older
        WHERE older.story_id = ${storyId} AND older.deleted_at IS NULL
          AND older.id < ${storyId}
        ORDER BY older.id ASC LIMIT 1
      ), ${storyId}::uuid) AND COALESCE((
        SELECT newer.id FROM rss_feed_items newer
        WHERE newer.story_id = ${storyId} AND newer.deleted_at IS NULL
          AND newer.id > ${storyId}
        ORDER BY newer.id DESC LIMIT 1
      ), ${storyId}::uuid)`
}

type StoryItemSummary = {
  title: string
  summary: string
}

export async function getStoryItemSummaries(
  storyId: string,
  options: QueryOptions = {},
): Promise<StoryItemSummary[]> {
  const { rows } = await read(
    sql`/* getStoryItemSummaries */
    SELECT
      JSON_AGG(
        json_build_object(
          'title',
          rfi.data->>'title',
          'summary',
          COALESCE(
            NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(rfi.data->>'contentSnippet', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''),
            NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(rfi.data->>'summary', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''),
            NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(rfi.data->>'description', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''),
            NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(rfi.data->>'media:description', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''),
            ''
          )
        )
        ORDER BY rfi.published_at ASC
      ) FILTER (WHERE rfi.data->>'title' IS NOT NULL AND rfi.data->>'title' <> '') AS item_summaries`.append(
      activeStoryItemsFrom(storyId),
    ),
    options,
  )
  return (rows[0]?.item_summaries as StoryItemSummary[] | null) ?? []
}
