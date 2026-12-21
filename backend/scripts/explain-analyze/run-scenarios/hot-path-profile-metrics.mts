import { withRollbackFixture } from './rollback-fixture.mts'
import assert from 'node:assert/strict'
import { read, write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { getUserPostTypeFacets } from '@services/posts/search/get-facets'
import { getNudgeSignals } from '@services/my/nudge-signals'
import { PROFILE_COUNT_CAP_DEFAULT } from '@services/users/profile-count-cap'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { getPrivateUserByAny, getUserMetricsByAnyCached } from '../run-services.mts'
import {
  PROFILE_POST_COUNTS_AUTHOR_ID,
  PROFILE_POST_COUNT_PER_TYPE,
  seedProfilePostCounts,
} from '../seed-data/profile-post-counts.mts'

const PROFILE_POST_COUNT_QUERIES = [
  'getUserPostTypeFacetsReview',
  'getUserPostTypeFacetsDiscussion',
  'getUserPostTypeFacetsComment',
] as const

async function profilePostTypeIndexLeaves(): Promise<
  Record<'review' | 'discussion' | 'comment', string[]>
> {
  const { rows } = await read<{
    post_type: 'review' | 'discussion' | 'comment'
    index_name: string
  }>(
    `/* profilePostTypeIndexLeaves */
     SELECT 'review' AS post_type, index_class.relname AS index_name
     FROM pg_partition_tree('idx_posts__created_by_id__is_anonymous__review'::regclass) tree
     JOIN pg_class index_class ON index_class.oid = tree.relid
     WHERE tree.isleaf
     UNION ALL
     SELECT 'discussion', index_class.relname
     FROM pg_partition_tree('idx_posts__created_by_id__is_anonymous__discussion'::regclass) tree
     JOIN pg_class index_class ON index_class.oid = tree.relid
     WHERE tree.isleaf
     UNION ALL
     SELECT 'comment', index_class.relname
     FROM pg_partition_tree('idx_posts__created_by_id__is_anonymous__comment'::regclass) tree
     JOIN pg_class index_class ON index_class.oid = tree.relid
     WHERE tree.isleaf`,
  )
  const leaves = {
    review: rows.filter(row => row.post_type === 'review').map(row => row.index_name),
    discussion: rows.filter(row => row.post_type === 'discussion').map(row => row.index_name),
    comment: rows.filter(row => row.post_type === 'comment').map(row => row.index_name),
  }
  for (const postType of ['review', 'discussion', 'comment'] as const) {
    if (leaves[postType].length === 0) {
      throw new Error(`Profile counts need the ${postType} index leaves`)
    }
  }
  return leaves
}

/** Each profile post type is counted on its own author index across id ranges. */
export async function runUserProfileMetricsScenario(): Promise<void> {
  const indexLeaves = await profilePostTypeIndexLeaves()
  registerScenarioContract('user-profile-metrics', {
    expectations: [
      // Saved-post private counts still look up about 5,000 posts.
      { kind: 'maxProcessedRows', relation: 'posts', max: 6_000 },
      {
        kind: 'usesIndexes',
        indexes: indexLeaves.review,
        anyOf: true,
        queryContains: PROFILE_POST_COUNT_QUERIES[0],
      },
      {
        kind: 'usesIndexes',
        indexes: indexLeaves.discussion,
        anyOf: true,
        queryContains: PROFILE_POST_COUNT_QUERIES[1],
      },
      {
        kind: 'usesIndexes',
        indexes: indexLeaves.comment,
        anyOf: true,
        queryContains: PROFILE_POST_COUNT_QUERIES[2],
      },
    ],
    crossPartition: {
      posts: "Profile totals count this author's posts of each type across id ranges.",
    },
  })
  await caches.user_metrics.invalidateCacheGetByAny(seedUser.id)
  // An administrator reads shared totals and live private counts in the same request.
  await runAndCapture('user-profile-metrics', () =>
    getUserMetricsByAnyCached(seedUser.id, { ...seedUser, roles: ['administrator'] }),
  )
  await runProfilePostTypeCountsScenario()
}

async function runProfilePostTypeCountsScenario(): Promise<void> {
  try {
    await withRollbackFixture(async transaction => {
      await seedProfilePostCounts(transaction)
      // Refresh every relation in the publication eligibility predicate, including dormant branches.
      await write(`/* analyzeProfilePostCounts */ ANALYZE
      posts, user_suspensions, communities, community_post_reviews, community_members,
      relation__user__follow__user, story_posts, stories, rss_feed_items,
      rss_feed_item_sources, rss_feeds`)
      const author = await getPrivateUserByAny(PROFILE_POST_COUNTS_AUTHOR_ID)
      assert(author, 'The scale profile author must exist')
      const indexLeaves = await profilePostTypeIndexLeaves()
      registerScenarioContract('profile-post-type-counts', {
        expectations: [
          // Each type visits 2,000 candidates and their keyed thread roots, not all 6,000 posts.
          { kind: 'maxProcessedRows', relation: 'posts', max: 5_000 },
          { kind: 'maxBitmapIndexRows', max: 2_500 },
          ...(['review', 'discussion', 'comment'] as const).map((postType, index) => ({
            kind: 'usesIndexes' as const,
            indexes: indexLeaves[postType],
            anyOf: true,
            queryContains: PROFILE_POST_COUNT_QUERIES[index],
          })),
        ],
        forbidSequentialScans: ['posts'],
        crossPartition: {
          posts: "The scale profile counts this author's capped totals across all post id ranges.",
        },
      })
      await runAndCapture('profile-post-type-counts', async () => {
        const counts = await getUserPostTypeFacets(author.id)
        // The author has more posts of each type than the cap, so each count stops at the cap.
        assert(PROFILE_POST_COUNT_PER_TYPE > PROFILE_COUNT_CAP_DEFAULT)
        const capped = { count: PROFILE_COUNT_CAP_DEFAULT, capped: true }
        assert.deepEqual(counts, { review: capped, discussion: capped, comment: capped })
      })
      registerScenarioContract('feed-nudge-signals', {
        expectations: [
          // Each EXISTS arm stops at its first row, whatever the author's post total.
          { kind: 'maxProcessedRows', relation: 'posts', max: 10 },
          {
            kind: 'usesIndexes',
            indexes: [...indexLeaves.review, ...indexLeaves.discussion, ...indexLeaves.comment],
            anyOf: true,
            queryContains: 'getNudgeSignals',
          },
        ],
        forbidSequentialScans: ['posts'],
        crossPartition: {
          posts: "The author's first post of each type can sit in any id range.",
        },
      })
      await runAndCapture('feed-nudge-signals', async () => {
        const signals = await getNudgeSignals(author.id)
        assert.equal(signals.has_posted, true)
      })
    })
  } finally {
    await write('/* analyzeAfterProfilePostCountsCleanup */ ANALYZE posts')
  }
}
