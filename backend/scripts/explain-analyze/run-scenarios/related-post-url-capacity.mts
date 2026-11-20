import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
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
const RELATED_POSTS = Math.ceil(POSTS_PER_URL / 2)
// Request 50 alias URLs so both canonical branches stay non-empty and pay their real join cost.
const ALIAS_URL_COUNT = 50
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
  // Give one URL 51 distinct candidates across both production branches and each other URL one.
  // aliasTargets.slice(1) gets canonical link posts; aliasTargets[0] gets aliasRelatedPostId via
  // relation__post__related__url so both canonical lookup branches return verified hits.
  const extraLinks = Array<string>(POSTS_PER_URL - RELATED_POSTS).fill(hotUrlId)
  const discussions = Array<null>(RELATED_POSTS + 1).fill(null)
  const { rows } = await query<FixturePost>(
    `/* seedRelatedPostUrlCapacityPosts */ INSERT INTO posts (
      created_via, post_type, title, created_by_id, url_id, approved_at,
      gemini_embedding_2_content_sha256, bedrock_nova_multimodal_v1_content_sha256, llm_moderation_content_sha256
    ) SELECT 'system', (CASE WHEN url_id IS NULL THEN 'discussion' ELSE 'link' END)::post_types,
      'EXPLAIN related post', $2, url_id, CURRENT_TIMESTAMP, $3, $3, $3
    FROM unnest($1::uuid[]) AS input(url_id) RETURNING id, url_id`,
    [
      [...directUrls, ...aliasTargets.slice(1), ...extraLinks, ...discussions],
      seedUser.id,
      contentHash('related-post-cap'),
    ],
  )
  const discIds = rows.filter(post => post.url_id === null).map(post => post.id)
  const aliasRelatedPostId = discIds[RELATED_POSTS]!
  await query(
    `/* seedRelatedPostUrlCapacityRelations */ INSERT INTO relation__post__related__url (
      subject_id, object_id, created_by_id, votes_score_up, votes_count_up
    ) SELECT post_id, $2::uuid, $3::uuid, 1, 1 FROM unnest($1::uuid[]) AS input(post_id)
    UNION ALL SELECT $4::uuid, $5::uuid, $3::uuid, 1, 1`,
    [discIds.slice(0, RELATED_POSTS), hotUrlId, seedUser.id, aliasRelatedPostId, aliasTargets[0]!],
  )
  return { posts: rows, aliasRelatedPostId }
}

async function seedFixture() {
  const directUrlCount = URL_COUNT - ALIAS_URL_COUNT
  const prefix = `related-post-capacity-${randomUUID()}`
  await using query = await beginTransaction()
  const { rows: rootRows } = await query<{ id: string }>(
    `/* seedRelatedPostUrlCapacityRoots */ INSERT INTO urls (url, hostname_id, pathname, search_params)
    SELECT 'https://seed-host-0.example.com/' || $1::text || '/r/' || serial,
      $2::uuid, '/' || $1::text || '/r/' || serial, '{}'::jsonb
    FROM generate_series(1, $3::int) AS input(serial) RETURNING id`,
    [prefix, seedHostnameIds[0], URL_COUNT + BACKGROUND_CANONICAL_ROOTS],
  )
  const rootIds = rootRows.map(row => row.id)
  const directUrls = rootIds.slice(0, directUrlCount)
  const aliasTargets = rootIds.slice(directUrlCount, URL_COUNT)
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
    [prefix, seedHostnameIds[0], [...aliasTargets, ...bgTargets]],
  )
  const aliasIds = aliasRows.map(row => row.id)
  const aliasUrls = aliasIds.slice(0, ALIAS_URL_COUNT)
  const { posts, aliasRelatedPostId } = await seedPosts(query, directUrls, aliasTargets)
  await query.commit()
  return {
    urlIds: [...directUrls, ...aliasUrls],
    directUrls,
    aliasUrls,
    aliasTargets,
    rootIds,
    aliasIds,
    posts,
    aliasRelatedPostId,
  }
}

async function deleteFixture(fixture: Awaited<ReturnType<typeof seedFixture>>): Promise<void> {
  await using query = await beginTransaction()
  // Deleting the owned posts also cascades to the fixture's related-URL rows.
  await query(
    `/* deleteRelatedPostUrlCapacityPosts */ DELETE FROM posts WHERE id = ANY($1::uuid[])`,
    [fixture.posts.map(post => post.id)],
  )
  await query(
    `/* deleteRelatedPostUrlCapacityAliases */ DELETE FROM urls WHERE id = ANY($1::uuid[])`,
    [fixture.aliasIds],
  )
  await query(
    `/* deleteRelatedPostUrlCapacityRoots */ DELETE FROM urls WHERE id = ANY($1::uuid[])`,
    [fixture.rootIds],
  )
  await query.commit()
}

export async function runRelatedPostUrlCapacityScenario(): Promise<void> {
  const scenario = 'related-posts-by-url-at-cap'
  await postsWorkConfig.waitForInitialization()
  const fixture = await seedFixture()
  const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
    max_posts_per_url: POSTS_PER_URL,
  })
  try {
    // Refresh selectivity so Postgres sees both the background aliases and positive-vote links
    // instead of treating the 2 base-seeded positive links as a 1-row outer loop over 400 URLs.
    await write(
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
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'noSeqScan', relation: 'urls' },
        { kind: 'usesIndexes', indexes: ['urls_pkey'] },
        { kind: 'maxProcessedRows', relation: 'urls', max: URL_COUNT },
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
    await deleteFixture(fixture)
    await write(
      '/* analyzeRelatedPostUrlCapacityCleanup */ ANALYZE urls, posts, relation__post__related__url',
    )
  }
}
