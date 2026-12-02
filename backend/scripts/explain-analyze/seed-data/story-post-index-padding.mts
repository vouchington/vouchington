import type { TransactionQuery } from '@data-stores/psql'
import { postSeedTimestampMs, seedUuid, seedUuidAtTimestamp } from './common.mts'

const PADDING_COUNT = 600
const PADDING_POST_INDEX_START = 800_000
const DAYS_BEFORE_WINDOW = 40

/**
 * story_posts is otherwise small enough that a nested seq scan beats its primary key.
 * These rows sit outside the 30-day search window. The scenario rolls them back after capture.
 */
export async function seedStoryPostIndexPadding(
  initiatedById: string,
  transaction: TransactionQuery,
): Promise<void> {
  const { postIds, storyIds } = paddingIds()
  await transaction(
    `/* seedStoryPostIndexPadding:stories */ INSERT INTO stories (id, title)
     SELECT id, 'Story post index padding' FROM UNNEST($1::uuid[]) AS seed(id)`,
    [storyIds],
  )
  await transaction(
    `/* seedStoryPostIndexPadding:posts */ INSERT INTO posts (
       id, created_via, post_type, title, created_by_id, approved_at,
       gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
     SELECT id, 'system', 'story', 'Story post index padding', $2, CURRENT_TIMESTAMP,
       decode(repeat('ab', 32), 'hex'), decode(repeat('ab', 32), 'hex')
     FROM UNNEST($1::uuid[]) AS seed(id)`,
    [postIds, initiatedById],
  )
  await transaction(
    `/* seedStoryPostIndexPadding:links */ INSERT INTO story_posts (post_id, story_id, initiated_by_id)
     SELECT post_id, story_id, $3
     FROM UNNEST($1::uuid[], $2::uuid[]) AS seed(post_id, story_id)`,
    [postIds, storyIds, initiatedById],
  )
  await transaction(`/* seedStoryPostIndexPadding:analyze */ ANALYZE posts, story_posts, stories,
    rss_feed_items, rss_feed_item_sources, rss_feeds, user_suspensions, communities,
    community_members, community_post_reviews, relation__user__follow__user`)
  // Earlier scenarios may analyze an empty, allocated heap. Own the final corpus statistics
  // so each correlated eligibility probe sees the padding cardinality in both plan modes.
  await transaction('/* analyzeStoryPostIndexPadding */ ANALYZE story_posts')
}

function paddingIds(): { postIds: string[]; storyIds: string[] } {
  const postMs = postSeedTimestampMs(0) - DAYS_BEFORE_WINDOW * 24 * 60 * 60 * 1000
  const postIds: string[] = []
  const storyIds: string[] = []
  for (let index = 0; index < PADDING_COUNT; index += 1) {
    postIds.push(seedUuidAtTimestamp(postMs, PADDING_POST_INDEX_START + index))
    storyIds.push(seedUuid(index, 'bd'))
  }
  return { postIds, storyIds }
}
