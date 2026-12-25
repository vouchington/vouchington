import { beginTransaction, write } from '@data-stores/psql'
import { searchPendingPosts } from '@services/communities/publications/get'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  contentHash,
  postSeedTimestampMs,
  seedUuid,
  seedUuidAtTimestamp,
} from '../seed-data/common.mts'

const APPROVED_COUNT = 2_000
const PENDING_COUNT = 60
const PAGE_SIZE = 25

function pendingDensityPostId(index: number): string {
  return seedUuidAtTimestamp(postSeedTimestampMs(0) + (index + 1) * 1000, 800_000 + index)
}

/** Many approved reviews and a few pending ones, so the keyset cannot walk the approved rows. */
export async function runPendingReviewDensityScenario(): Promise<void> {
  const communityId = seedUuid(80_000, '22')
  const authorId = seedUuid(0, '01')
  const postIds = Array.from({ length: APPROVED_COUNT + PENDING_COUNT }, (_, index) =>
    pendingDensityPostId(index),
  )
  const hash = contentHash('pending-review-density')
  try {
    await using transaction = await beginTransaction()
    await transaction(
      `/* seedExplainPendingDensityCommunity */ INSERT INTO communities
         (id, name, slug, created_by_id, created_via)
       VALUES ($1, 'Explain pending density', 'explain-pending-density', $2, 'system')
       ON CONFLICT DO NOTHING`,
      [communityId, authorId],
    )
    await transaction(
      `/* seedExplainPendingDensityPosts */ INSERT INTO posts
         (id, created_via, post_type, title, markdown, created_by_id, community_id,
          llm_moderation_content_sha256, gemini_embedding_2_content_sha256)
       SELECT input.id, 'system', 'discussion', 'Pending density ' || input.ordinal,
         'Approved reviews must not sit in the pending keyset', $2, $3, $4, $4
       FROM unnest($1::uuid[]) WITH ORDINALITY AS input(id, ordinal)
       ON CONFLICT DO NOTHING`,
      [postIds, authorId, communityId, hash],
    )
    await transaction(
      `/* seedExplainPendingDensityReviews */ INSERT INTO community_post_reviews
         (community_id, post_id, submitted_by_id, queued_at, reviewed_at, approved_at)
       SELECT $1, input.id, $2,
         -- Pairs share a queue time, so the page boundary falls on the post id tie-break.
         CURRENT_TIMESTAMP - (input.ordinal / 2) * INTERVAL '1 second',
         CASE WHEN input.ordinal <= $4 THEN CURRENT_TIMESTAMP END,
         CASE WHEN input.ordinal <= $4 THEN CURRENT_TIMESTAMP END
       FROM unnest($3::uuid[]) WITH ORDINALITY AS input(id, ordinal)
       ON CONFLICT (post_id) DO NOTHING`,
      [communityId, authorId, postIds, APPROVED_COUNT],
    )
    await transaction(`/* analyzeExplainPendingDensity */ ANALYZE community_post_reviews, posts`)
    const first = await searchPendingPosts(communityId, { limit: PAGE_SIZE, query: transaction })
    const pages = [
      ['search-pending-posts-dense-approved', undefined],
      ['search-pending-posts-continuation', first.page_info.end_cursor!],
    ] as const
    for (const [scenario, after] of pages) {
      registerScenarioContract(scenario, {
        expectations: [
          { kind: 'usesIndexes', indexes: ['idx_comm_post_reviews__queue_pending'] },
          { kind: 'maxProcessedRows', relation: 'community_post_reviews', max: 40 },
          { kind: 'maxProcessedRows', relation: 'posts', max: 200 },
        ],
        crossPartition: {
          posts: 'Pending review hydration looks up each inspected post id across post partitions.',
        },
      })
      await runAndCapture(
        scenario,
        () => searchPendingPosts(communityId, { limit: PAGE_SIZE, after, query: transaction }),
        undefined,
        'searchPendingPosts',
        { transaction },
      )
    }
  } finally {
    // The rollback restores the statistics rows but not the in-place relation tuple counts.
    await write(
      '/* analyzeExplainPendingDensityRestoreStats */ ANALYZE community_post_reviews, posts',
    )
  }
}
