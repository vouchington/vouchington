import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { paginationMaxima } from '@services/pagination/config'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import { postsWorkConfig, postsWorkMaxValues } from '@services/posts/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { heavyFollowUser, runAndCapture } from '../run-support.mts'
import {
  deleteRelatedPostUrlCapacityFixture,
  seedRelatedPostUrlCapacityFixture,
} from '../seed-data/related-post-url-capacity.mts'

const POSTS_PER_URL = postsWorkMaxValues.max_posts_per_url
// Each primary feed item can contribute its own URL and three distinct story preview URLs.
const URL_COUNT = paginationMaxima.max_limit * 4
const RELATED_POSTS = Math.ceil(POSTS_PER_URL / 2)
const ALIAS_URL_COUNT = 50

export async function runRelatedPostUrlCapacityScenario(): Promise<void> {
  const scenario = 'related-posts-by-url-at-cap'
  await postsWorkConfig.waitForInitialization()
  const fixture = await seedRelatedPostUrlCapacityFixture({
    urlCount: URL_COUNT,
    aliasUrlCount: ALIAS_URL_COUNT,
    postsPerUrl: POSTS_PER_URL,
    relatedPosts: RELATED_POSTS,
  })
  const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
    max_posts_per_url: POSTS_PER_URL,
  })
  try {
    // Refresh visibility map and stats so canonical alias and link-post cardinalities match
    // steady-state production rather than the sparse base seed.
    await write('/* vacuumRelatedPostUrlCapacityUrls */ VACUUM (ANALYZE) urls')
    await write('/* analyzeRelatedPostUrlCapacityPosts */ ANALYZE posts')
    await write('/* analyzeRelatedPostUrlCapacity */ ANALYZE relation__post__related__url')
    const hotUrlId = fixture.directUrls[0]!
    const aliasByTarget = new Map(
      fixture.aliasTargets.map((targetId, index) => [targetId, fixture.aliasUrls[index]!]),
    )
    const candidatesByUrl = Map.groupBy(fixture.posts, post => {
      if (post.id === fixture.aliasRelatedPostId) return fixture.aliasUrls[0]!
      if (post.url_id === null) return hotUrlId
      return aliasByTarget.get(post.url_id) ?? post.url_id
    })
    const expected = Object.fromEntries(
      [...candidatesByUrl].map(([urlId, candidates]) => [
        urlId,
        candidates
          .map(post => post.id)
          .toSorted()
          .slice(-POSTS_PER_URL),
      ]),
    )
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'noSeqScan', relation: 'urls' },
        { kind: 'usesIndexes', indexes: ['idx_urls__id__canonical_url_id'] },
        { kind: 'maxProcessedRows', relation: 'urls', max: ALIAS_URL_COUNT },
        // Candidate and visibility-root lookups each visit the fixture posts once.
        {
          kind: 'maxProcessedRows',
          relation: 'posts',
          max: fixture.posts.length * 2 + POSTS_PER_URL * 2,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__post__related__url',
          max: POSTS_PER_URL * 2,
        },
        { kind: 'custom', name: 'canonicalUrlIdSeek' },
      ],
      crossPartition: { posts: 'The batch can match discussion and link posts across ID ranges.' },
    })
    await runAndCapture(
      scenario,
      async () => {
        const actual = await getPostIdsByUrlIds(heavyFollowUser, fixture.urlIds)
        assert.equal(Object.keys(actual).length, URL_COUNT)
        assert.equal(actual[hotUrlId]?.length, POSTS_PER_URL)
        for (const [urlId, postIds] of Object.entries(expected)) {
          assert.deepEqual(actual[urlId]?.toSorted(), postIds)
        }
      },
      undefined,
      'getPostIdsByUrlIds',
      { exactCapturedNames: ['getPostIdsByUrlIds'] },
    )
  } finally {
    restore()
    await deleteRelatedPostUrlCapacityFixture(fixture)
    await write('/* analyzeRelatedPostUrlCapacityUrlsCleanup */ ANALYZE urls')
    await write('/* analyzeRelatedPostUrlCapacityPostsCleanup */ ANALYZE posts')
    await write('/* analyzeRelatedPostUrlCapacityCleanup */ ANALYZE relation__post__related__url')
  }
}
