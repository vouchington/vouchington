import { invalidateHackerNewsState } from './hacker-news-cache.mts'
import { reconcileAliasedHackerNewsTotals } from './hacker-news-alias-cleanup.mts'
import {
  getHackerNewsReferenceLimit,
  hackerNewsReferenceMaxValues,
} from './hacker-news-reference-limits.mts'
import { enqueueHackerNewsFlagsBestEffort } from '@queues/hacker-news-flags/enqueues'
import {
  beginTransaction,
  registerPostCommitAction,
  type TransactionQuery,
} from '@data-stores/psql'
import { getHackerNewsWorkLimit, hackerNewsWorkConfig } from './hacker-news-work-limits.mts'
import type {
  HackerNewsCommentReference,
  HackerNewsStoryReference,
} from './hacker-news-references-types.mts'

export type HackerNewsReferenceRefresh = {
  urlId: string
  storyCount: number
  commentCount: number
  stories: HackerNewsStoryReference[]
  comments: HackerNewsCommentReference[]
}

/**
 * Replace the cached facts for canonical URLs. Totals include hits beyond the stored caps.
 */
export async function replaceHackerNewsReferences(
  batch: HackerNewsReferenceRefresh[],
): Promise<void> {
  if (batch.length === 0) return
  if (new Set(batch.map(item => item.urlId)).size !== batch.length) {
    throw new Error('Duplicate URL in Hacker News refresh batch')
  }

  const sorted = batch.toSorted((a, b) => a.urlId.localeCompare(b.urlId))
  await hackerNewsWorkConfig.waitForInitialization()
  const configuredSize = getHackerNewsWorkLimit('write_batch_size')
  const batchSize = Math.min(configuredSize, 1000)
  for (let offset = 0; offset < sorted.length; offset += batchSize) {
    await replaceHackerNewsReferenceChunk(sorted.slice(offset, offset + batchSize)) // oxlint-disable-line no-await-in-loop -- sequential capped transactions bound connection pressure and preserve lock order.
  }
}

async function replaceHackerNewsReferenceChunk(
  sorted: HackerNewsReferenceRefresh[],
): Promise<void> {
  await using query = await beginTransaction()
  // Serialize each refresh on its totals write and compare the version actually replaced.
  const { rows } = await query<{ url_id: string; presence_changed: boolean; inserted: boolean }>(
    `/* upsertHackerNewsTotals */
    INSERT INTO url_hacker_news_totals (url_id, story_count, comment_count, looked_up_at)
    SELECT x.url_id, x.story_count, x.comment_count, CURRENT_TIMESTAMP
    FROM jsonb_to_recordset($1::jsonb) AS x(url_id uuid, story_count int, comment_count int)
    JOIN urls url ON url.id = x.url_id AND url.canonical_url_id IS NULL
    ORDER BY x.url_id
    ON CONFLICT (url_id) DO UPDATE SET story_count = EXCLUDED.story_count,
      comment_count = EXCLUDED.comment_count, looked_up_at = EXCLUDED.looked_up_at
    RETURNING url_id, OLD.url_id IS NULL AS inserted, COALESCE(OLD.story_count > 0 OR OLD.comment_count > 0, false)
      <> (NEW.story_count > 0 OR NEW.comment_count > 0) AS presence_changed`,
    [
      JSON.stringify(
        sorted.map(item => ({
          url_id: item.urlId,
          story_count: item.storyCount,
          comment_count: item.commentCount,
        })),
      ),
    ],
  )
  if (rows.length === 0) return
  const acceptedIds = new Set(rows.map(row => row.url_id))
  registerPostCommitAction(query, () => invalidateHackerNewsState([...acceptedIds]))
  const accepted = sorted.filter(item => acceptedIds.has(item.urlId))
  const changedIds = rows.flatMap(row => (row.presence_changed ? [row.url_id] : []))
  if (changedIds.length)
    registerPostCommitAction(query, async () => {
      await enqueueHackerNewsFlagsBestEffort(changedIds)
    })

  // Removal uses the hard ceiling so lowering the insertion cap cannot leave older child rows.
  const payload = JSON.stringify(
    accepted.map(item => ({
      url_id: item.urlId,
      stories: item.stories.slice(0, getHackerNewsReferenceLimit('stories_per_url')),
      comments: item.comments.slice(0, getHackerNewsReferenceLimit('comments_per_url')),
    })),
  )

  await replaceStories(query, payload, accepted.length)
  await replaceComments(query, payload, accepted.length)
  await query.commit()
  const insertedIds = rows.flatMap(row => (row.inserted ? [row.url_id] : []))
  await reconcileAliasedHackerNewsTotals(insertedIds)
}

async function replaceStories(
  query: TransactionQuery,
  payload: string,
  urlCount: number,
): Promise<void> {
  await query(
    `/* deleteStaleHackerNewsStories */
    WITH candidates AS (
      SELECT old.url_id, old.hacker_news_item_id
      FROM jsonb_to_recordset($1::jsonb) AS x(url_id uuid, stories jsonb)
      JOIN url_hacker_news_stories AS old ON old.url_id = x.url_id
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(x.stories) AS s(hacker_news_item_id bigint)
        WHERE s.hacker_news_item_id = old.hacker_news_item_id
      )
      ORDER BY old.url_id, old.hacker_news_item_id
      LIMIT $2
    )
    DELETE FROM url_hacker_news_stories AS old USING candidates
    WHERE old.url_id = candidates.url_id
      AND old.hacker_news_item_id = candidates.hacker_news_item_id`,
    [payload, urlCount * hackerNewsReferenceMaxValues.stories_per_url],
  )
  await query(
    `/* upsertHackerNewsStories */
    INSERT INTO url_hacker_news_stories (url_id, hacker_news_item_id, points, reply_count, posted_at)
    SELECT x.url_id, s.hacker_news_item_id, s.points, s.reply_count, s.posted_at
    FROM jsonb_to_recordset($1::jsonb) AS x(url_id uuid, stories jsonb)
    CROSS JOIN LATERAL jsonb_to_recordset(x.stories)
      AS s(hacker_news_item_id bigint, points int, reply_count int, posted_at timestamptz)
    ORDER BY x.url_id, s.hacker_news_item_id
    ON CONFLICT (url_id, hacker_news_item_id) DO UPDATE SET
      points = EXCLUDED.points, reply_count = EXCLUDED.reply_count, posted_at = EXCLUDED.posted_at
    WHERE (url_hacker_news_stories.points, url_hacker_news_stories.reply_count, url_hacker_news_stories.posted_at)
      IS DISTINCT FROM (EXCLUDED.points, EXCLUDED.reply_count, EXCLUDED.posted_at)`,
    [payload],
  )
}

async function replaceComments(
  query: TransactionQuery,
  payload: string,
  urlCount: number,
): Promise<void> {
  await query(
    `/* deleteStaleHackerNewsComments */
    WITH candidates AS (
      SELECT old.url_id, old.hacker_news_item_id
      FROM jsonb_to_recordset($1::jsonb) AS x(url_id uuid, comments jsonb)
      JOIN url_hacker_news_comments AS old ON old.url_id = x.url_id
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(x.comments) AS c(hacker_news_item_id bigint)
        WHERE c.hacker_news_item_id = old.hacker_news_item_id
      )
      ORDER BY old.url_id, old.hacker_news_item_id
      LIMIT $2
    )
    DELETE FROM url_hacker_news_comments AS old USING candidates
    WHERE old.url_id = candidates.url_id
      AND old.hacker_news_item_id = candidates.hacker_news_item_id`,
    [payload, urlCount * hackerNewsReferenceMaxValues.comments_per_url],
  )
  await query(
    `/* upsertHackerNewsComments */
    INSERT INTO url_hacker_news_comments (url_id, hacker_news_item_id, parent_story_item_id, posted_at)
    SELECT x.url_id, c.hacker_news_item_id, c.parent_story_item_id, c.posted_at
    FROM jsonb_to_recordset($1::jsonb) AS x(url_id uuid, comments jsonb)
    CROSS JOIN LATERAL jsonb_to_recordset(x.comments)
      AS c(hacker_news_item_id bigint, parent_story_item_id bigint, posted_at timestamptz)
    ORDER BY x.url_id, c.hacker_news_item_id
    ON CONFLICT (url_id, hacker_news_item_id) DO UPDATE SET
      parent_story_item_id = EXCLUDED.parent_story_item_id, posted_at = EXCLUDED.posted_at
    WHERE (url_hacker_news_comments.parent_story_item_id, url_hacker_news_comments.posted_at)
      IS DISTINCT FROM (EXCLUDED.parent_story_item_id, EXCLUDED.posted_at)`,
    [payload],
  )
}
