import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import type { QueryExecutor } from '@data-stores/psql/types'
import { paginationMaxima } from '@services/pagination/config'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import { postsWorkConfig, postsWorkMaxValues } from '@services/posts/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { heavyFollowUser, runAndCapture, seedHostnameIds, seedUser } from '../run-support.mts'
import { contentHash } from '../seed-data/common.mts'

const POSTS_PER_URL = postsWorkMaxValues.max_posts_per_url
// Each primary feed item can contribute its own URL and three distinct story preview URLs.
const URL_COUNT = paginationMaxima.max_limit * 4
// The busiest URL holds many more posts than the limit in each source, so a read that does not
// stop at the limit processes far more rows than the bounds below allow.
const HOT_POSTS_PER_SOURCE = POSTS_PER_URL * 10
// Request 50 alias URLs so both canonical branches stay non-empty and pay their real join cost.
const ALIAS_URL_COUNT = 50
// These requested URLs are all aliases of the busiest URL, so a read repeated for each requested
// URL, instead of once for the shared URL, processes far more rows than the bounds below allow.
const SHARED_ALIAS_URL_COUNT = 100
// Populate idx_urls__canonical_url_id__id with 5k aliases across 15k roots so walking the
// partial index instead of seeking urls_pkey pays for thousands of unrelated canonical rows.
const BACKGROUND_CANONICAL_ROOTS = 15_000
const BACKGROUND_CANONICAL_ALIASES = 5_000

type FixturePost = { id: string; url_id: string | null }

async function seedPosts(
  query: QueryExecutor,
  directUrls: string[],
  aliasTargets: string[],
): Promise<{ posts: FixturePost[]; aliasRelatedPostId: string }> {
  const hotUrlId = directUrls[0]!
  // Give one URL many distinct candidates in both production branches and each other URL one.
  // aliasTargets.slice(1) gets canonical link posts; aliasTargets[0] gets aliasRelatedPostId via
  // relation__post__related__url so both canonical lookup branches return verified hits.
  // Link posts and discussions alternate in age, so the newest posts come from both sources.
  const hotPosts = Array.from({ length: HOT_POSTS_PER_SOURCE }, () => [hotUrlId, null]).flat()
  const { rows } = await query<FixturePost>(
    `/* seedRelatedPostUrlCapacityPosts */ INSERT INTO posts (
      created_via, post_type, title, created_by_id, url_id, approved_at,
      gemini_embedding_2_content_sha256, llm_moderation_content_sha256
    ) SELECT 'system', (CASE WHEN url_id IS NULL THEN 'discussion' ELSE 'link' END)::post_types,
      'EXPLAIN related post', $2, url_id, CURRENT_TIMESTAMP, $3, $3
    FROM unnest($1::uuid[]) AS input(url_id) RETURNING id, url_id`,
    [
      [...directUrls.slice(1), ...aliasTargets.slice(1), ...hotPosts, null],
      seedUser.id,
      contentHash('related-post-cap'),
    ],
  )
  const discIds = rows.filter(post => post.url_id === null).map(post => post.id)
  const aliasRelatedPostId = discIds[HOT_POSTS_PER_SOURCE]!
  await query(
    `/* seedRelatedPostUrlCapacityRelations */ INSERT INTO relation__post__related__url (
      subject_id, object_id, created_by_id, votes_score_up, votes_count_up
    ) SELECT post_id, $2::uuid, $3::uuid, 1, 1 FROM unnest($1::uuid[]) AS input(post_id)
    UNION ALL SELECT $4::uuid, $5::uuid, $3::uuid, 1, 1`,
    [
      discIds.slice(0, HOT_POSTS_PER_SOURCE),
      hotUrlId,
      seedUser.id,
      aliasRelatedPostId,
      aliasTargets[0]!,
    ],
  )
  return { posts: rows, aliasRelatedPostId }
}

async function seedFixture(query: TransactionQuery) {
  const directUrlCount = URL_COUNT - ALIAS_URL_COUNT - SHARED_ALIAS_URL_COUNT
  const prefix = `related-post-capacity-${randomUUID()}`
  const { rows: rootRows } = await query<{ id: string }>(
    `/* seedRelatedPostUrlCapacityRoots */ INSERT INTO urls (url, hostname_id, pathname, search_params)
    SELECT 'https://seed-host-0.example.com/' || $1::text || '/r/' || serial,
      $2::uuid, '/' || $1::text || '/r/' || serial, '{}'::jsonb
    FROM generate_series(1, $3::int) AS input(serial) RETURNING id`,
    [prefix, seedHostnameIds[0], URL_COUNT + BACKGROUND_CANONICAL_ROOTS],
  )
  const rootIds = rootRows.map(row => row.id)
  const directUrls = rootIds.slice(0, directUrlCount)
  const aliasTargets = rootIds.slice(directUrlCount, directUrlCount + ALIAS_URL_COUNT)
  const sharedTargets = Array<string>(SHARED_ALIAS_URL_COUNT).fill(directUrls[0]!)
  // Spread background aliases across the 15k roots so canonical_url_id keeps realistic ndistinct.
  const bgTargets = Array.from(
    { length: BACKGROUND_CANONICAL_ALIASES },
    (_, i) => rootIds[URL_COUNT + (i % BACKGROUND_CANONICAL_ROOTS)]!,
  )
  const { rows: aliasRows } = await query<{ id: string }>(
    `/* seedRelatedPostUrlCapacityAliases */ INSERT INTO urls (
      url, hostname_id, pathname, search_params, canonical_url_id
    ) SELECT 'https://seed-host-0.example.com/' || $1::text || '/a/' || ordinal,
      $2::uuid, '/' || $1::text || '/a/' || ordinal, '{}'::jsonb, target_id
    FROM unnest($3::uuid[]) WITH ORDINALITY AS input(target_id, ordinal) RETURNING id`,
    [prefix, seedHostnameIds[0], [...aliasTargets, ...sharedTargets, ...bgTargets]],
  )
  const aliasIds = aliasRows.map(row => row.id)
  const aliasUrls = aliasIds.slice(0, ALIAS_URL_COUNT)
  const sharedAliasUrls = aliasIds.slice(ALIAS_URL_COUNT, ALIAS_URL_COUNT + SHARED_ALIAS_URL_COUNT)
  const { posts, aliasRelatedPostId } = await seedPosts(query, directUrls, aliasTargets)
  return {
    urlIds: [...directUrls, ...aliasUrls, ...sharedAliasUrls],
    directUrls,
    aliasUrls,
    sharedAliasUrls,
    aliasTargets,
    posts,
    aliasRelatedPostId,
  }
}

export async function runRelatedPostUrlCapacityScenario(): Promise<void> {
  const scenario = 'related-posts-by-url-at-cap'
  await postsWorkConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
    max_posts_per_url: POSTS_PER_URL,
  })
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedFixture(transaction)
    // Refresh selectivity so Postgres sees both the background aliases and positive-vote links
    // instead of treating the 2 base-seeded positive links as a 1-row outer loop over 400 URLs.
    await transaction(
      '/* analyzeRelatedPostUrlCapacity */ ANALYZE urls, posts, relation__post__related__url',
    )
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
    for (const aliasUrlId of fixture.sharedAliasUrls) expected[aliasUrlId] = expected[hotUrlId]!
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'noSeqScan', relation: 'urls' },
        { kind: 'usesIndexes', indexes: ['urls_pkey'] },
        { kind: 'maxProcessedRows', relation: 'urls', max: URL_COUNT },
        // Each candidate and its visibility root: one post for each URL with its own posts, and at
        // most the limit from each source of the busiest URL, however many aliases request it.
        {
          kind: 'maxProcessedRows',
          relation: 'posts',
          max: (URL_COUNT - SHARED_ALIAS_URL_COUNT + POSTS_PER_URL * 2) * 2,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__post__related__url',
          max: POSTS_PER_URL * 2,
        },
      ],
      crossPartition: { posts: 'The batch can match discussion and link posts across ID ranges.' },
    })
    await runAndCapture(
      scenario,
      async () => {
        const actual = await getPostIdsByUrlIds(heavyFollowUser, fixture.urlIds, {
          query: transaction,
        })
        assert.equal(Object.keys(actual).length, URL_COUNT)
        assert.equal(actual[hotUrlId]?.length, POSTS_PER_URL)
        for (const [urlId, postIds] of Object.entries(expected)) {
          assert.deepEqual(actual[urlId]?.toSorted(), postIds)
        }
      },
      undefined,
      'getPostIdsByUrlIds',
      { exactCapturedNames: ['getPostIdsByUrlIds'], transaction },
    )
  } finally {
    restore()
    await write(
      '/* analyzeRelatedPostUrlCapacityCleanup */ ANALYZE urls, posts, relation__post__related__url',
    )
  }
}
