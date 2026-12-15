import { getHackerNewsReferenceLimit } from './hacker-news-reference-limits.mts'
import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import type {
  HackerNewsCommentReference,
  HackerNewsReferenceCounts,
  HackerNewsStoryReference,
} from './hacker-news-references-types.mts'

export type HackerNewsUrlItems = {
  stories: HackerNewsStoryReference[]
  comments: HackerNewsCommentReference[]
}

/** Keep one chunk in flight per list page, even when several entities share a URL. */
async function readInChunks(
  urlIds: readonly string[],
  kind: 'totals' | 'items',
  options: QueryOptions,
) {
  const batchSize = getHackerNewsReferenceLimit('url_batch_size')
  const unique = [...new Set(urlIds)]
  const rows = []
  for (let start = 0; start < unique.length; start += batchSize) {
    const ids = unique.slice(start, start + batchSize)
    // no-mistakes-disable-next-line query-reached-per-item: each read joins at most url_batch_size distinct IDs (hard max 1000), with separate story and comment caps per canonical URL.
    const chunk = await readReferenceChunk(ids, kind, options) // oxlint-disable-line no-await-in-loop -- serialize chunks to limit pool usage
    rows.push(...chunk)
  }
  return rows
}

/** Totals of a URL's canonical row, plus that row's id so callers can dedupe and read items. */
export type HackerNewsCanonicalTotals = HackerNewsReferenceCounts & { canonical_url_id: string }

/**
 * Totals for URLs whose canonical row Hacker News links at least once, keyed by the caller's
 * url id. References are stored on the canonical row, which `urls.canonical_url_id` reaches
 * after the fact, so each id resolves through `urls` first. One read per chunk of url ids.
 */
export async function getHackerNewsTotalsByUrlIds(
  urlIds: readonly string[],
  options: QueryOptions = {},
): Promise<Map<string, HackerNewsCanonicalTotals>> {
  const rows = await readInChunks(urlIds, 'totals', options)
  return new Map(
    rows.map(
      row =>
        [
          row.url_id as string,
          {
            canonical_url_id: row.canonical_url_id as string,
            story_count: Number(row.story_count),
            comment_count: Number(row.comment_count),
          },
        ] as [string, HackerNewsCanonicalTotals],
    ),
  )
}

/** Capped story and comment rows for a batch of canonical url ids (from the totals read). */
export async function getHackerNewsItemsByUrlIds(
  urlIds: readonly string[],
  options: QueryOptions = {},
): Promise<Map<string, HackerNewsUrlItems>> {
  const itemsByUrlId = new Map<string, HackerNewsUrlItems>()
  for (const row of await readInChunks(urlIds, 'items', options)) {
    const urlId = row.url_id as string
    const items = itemsByUrlId.get(urlId) ?? { stories: [], comments: [] }
    const postedAt = new Date(row.posted_at as Date | string).toISOString()
    itemsByUrlId.set(
      urlId,
      row.kind === 'story'
        ? {
            ...items,
            stories: [
              ...items.stories,
              {
                hacker_news_item_id: Number(row.hacker_news_item_id),
                points: Number(row.points),
                reply_count: Number(row.reply_count),
                posted_at: postedAt,
              },
            ],
          }
        : {
            ...items,
            comments: [
              ...items.comments,
              {
                hacker_news_item_id: Number(row.hacker_news_item_id),
                parent_story_item_id: Number(row.parent_story_item_id),
                posted_at: postedAt,
              },
            ],
          },
    )
  }
  return itemsByUrlId
}

async function readReferenceChunk(ids: string[], kind: 'totals' | 'items', options: QueryOptions) {
  if (kind === 'totals') {
    const { rows } = await read(
      `/* getHackerNewsTotalsByUrlIds */
      SELECT resolved.url_id,
             totals.url_id AS canonical_url_id,
             totals.story_count,
             totals.comment_count
      FROM (
        SELECT source.id AS url_id,
               COALESCE(source.canonical_url_id, source.id) AS canonical_id
        FROM urls source
        WHERE source.id = ANY($1::uuid[])
      ) resolved
      JOIN url_hacker_news_totals totals ON totals.url_id = resolved.canonical_id
      WHERE (totals.story_count > 0 OR totals.comment_count > 0)
    `,
      [ids],
      options,
    )
    return rows
  }
  const { rows } = await read(
    `/* getHackerNewsItemsByUrlIds */
    SELECT requested.url_id, selected.*
    FROM unnest($1::uuid[]) requested(url_id)
    CROSS JOIN LATERAL (
      (SELECT 'story' AS kind, hacker_news_item_id, points, reply_count,
              NULL::bigint AS parent_story_item_id, posted_at
       FROM url_hacker_news_stories WHERE url_id = requested.url_id
       ORDER BY points DESC, hacker_news_item_id DESC LIMIT $2)
      UNION ALL
      (SELECT 'comment', hacker_news_item_id, NULL, NULL, parent_story_item_id, posted_at
       FROM url_hacker_news_comments WHERE url_id = requested.url_id
       ORDER BY posted_at DESC, hacker_news_item_id DESC LIMIT $3)
    ) selected
  `,
    [
      ids,
      getHackerNewsReferenceLimit('stories_per_url'),
      getHackerNewsReferenceLimit('comments_per_url'),
    ],
    options,
  )
  return rows
}
