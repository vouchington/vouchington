import { activePostAliases } from './post-alias-indexes.mts'
import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { searchHostnameIdsNeedingCrawlerRefresh } from '@services/crawlers/refresh'
import { assertCommunityPostTopicsNotMuted } from '@services/communities/publications/muted-topics'
import { registerScenarioContract } from '../plan-expectations.mts'
import { seedUuid } from '../seed-data/common.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

const hostnameId = seedUuid(880_000, 'ed')
const communityId = seedUuid(880_001, 'ed')
const postId = seedUuid(880_002, 'ed')
const aliasPostId = seedUuid(880_004, 'ed')
const crawlerId = seedUuid(880_003, 'ed')
const crawlerNoiseCount = 1000
const crawlerNoiseIds = Array.from({ length: crawlerNoiseCount }, (_, index) =>
  seedUuid(881_000 + index, 'ed'),
)
const crawlerNoiseHostnameIds = Array.from({ length: crawlerNoiseCount }, (_, index) =>
  seedUuid(index, '02'),
)
const topicId = seedUuid(0, '04')

async function seedExistenceFixtures(transaction: TransactionQuery): Promise<void> {
  await transaction(
    `/* seedExistenceHostname */ INSERT INTO url_hostnames (id, hostname, is_crawlable)
    VALUES ($1::uuid, 'explain-existence-refresh.example.com', TRUE) ON CONFLICT (id) DO NOTHING`,
    [hostnameId],
  )
  await transaction(
    `/* seedExistenceCrawler */ INSERT INTO hostname_crawler_configurations (id, hostname_id, crawler_type)
    VALUES ($1::uuid, $2::uuid, 'fetch') ON CONFLICT (id) DO NOTHING`,
    [crawlerId, hostnameId],
  )
  await transaction(
    `/* seedExistenceCrawlerNoise */ INSERT INTO hostname_crawler_configurations
      (id, hostname_id, crawler_type)
    SELECT input.id, input.hostname_id, 'fetch'::crawler_types
    FROM unnest($1::uuid[], $2::uuid[]) AS input(id, hostname_id)
    ON CONFLICT (id) DO NOTHING`,
    [crawlerNoiseIds, crawlerNoiseHostnameIds],
  )
  await transaction(
    `/* seedExistenceCommunity */ INSERT INTO communities (id, name, slug, created_by_id, created_via)
    VALUES ($1::uuid, 'EXPLAIN existence', 'explain-existence-community', $2::uuid, 'system') ON CONFLICT (id) DO NOTHING`,
    [communityId, seedUser.id],
  )
  await transaction(
    `/* seedExistencePost */ INSERT INTO posts (id, created_by_id, post_type, title, markdown, created_via, gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
    SELECT id, $2::uuid, 'review', 'EXPLAIN existence', 'Review text', 'system', decode(repeat('00',32),'hex'), decode(repeat('00',32),'hex') FROM unnest($1::uuid[]) AS input(id)
    ON CONFLICT (id) DO NOTHING`,
    [[postId, aliasPostId], seedUser.id],
  )
  // A direct hit short-circuits the alias probe. Exercise both paths independently.
  await transaction(
    `/* seedExistenceAliasCategory */ INSERT INTO relation__post__category__topic_alias
       (subject_id, object_id, votes_score_up, votes_count_up)
     SELECT $1::uuid, id, 1, 1 FROM topic_aliases WHERE alias = 'seed-alias-0'`,
    [aliasPostId],
  )
  await transaction(
    `/* seedExistenceCategory */ INSERT INTO relation__post__category__topic (subject_id, object_id, votes_score_up, votes_count_up)
    VALUES ($1::uuid, $2::uuid, 1, 1) ON CONFLICT DO NOTHING`,
    [postId, topicId],
  )
  await transaction(
    `/* seedExistenceMute */ INSERT INTO relation__community__mute__topic (subject_id, object_id)
    VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`,
    [communityId, topicId],
  )
  await transaction(`/* analyzeExistenceFixtures */ ANALYZE url_hostnames, hostname_crawler_configurations,
    relation__post__category__topic, relation__post__category__topic_alias,
    relation__community__mute__topic, topic_aliases, post_explicit_topic_categories, post_topic_alias_sources`)
}

export async function runAggregateExistenceScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await seedExistenceFixtures(transaction)
    await captureExistenceScenarios(transaction)
  } finally {
    await write(`/* restoreExistenceFixtureStats */ ANALYZE url_hostnames, hostname_crawler_configurations,
      relation__post__category__topic, relation__post__category__topic_alias,
      relation__community__mute__topic, topic_aliases, post_explicit_topic_categories, post_topic_alias_sources`)
  }
}

async function captureExistenceScenarios(transaction: TransactionQuery): Promise<void> {
  registerScenarioContract('crawler-refresh-existing-stale', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 1 },
      { kind: 'maxProcessedRows', relation: 'hostname_crawler_configurations', max: 1 },
    ],
  })
  await runAndCapture(
    'crawler-refresh-existing-stale',
    async () => {
      assert.deepEqual(
        await searchHostnameIdsNeedingCrawlerRefresh(
          1,
          { readOnly: false, query: transaction },
          hostnameId,
          {
            sweepStartedAt: '2090-01-03T12:00:00Z',
          },
        ),
        [hostnameId],
      )
    },
    undefined,
    'searchHostnameIdsNeedingCrawlerRefresh',
    { transaction },
  )

  registerScenarioContract('community-muted-topic-exists', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'relation__post__category__topic', max: 1 },
      activePostAliases,
      { kind: 'maxProcessedRows', relation: 'relation__post__category__topic_alias', max: 1 },
      { kind: 'maxProcessedRows', relation: 'relation__community__mute__topic', max: 1 },
      { kind: 'maxProcessedRows', relation: 'topic_aliases', max: 1 },
    ],
  })
  await runAndCapture(
    'community-muted-topic-exists',
    async () => {
      for (const candidate of [postId, aliasPostId])
        await assert.rejects(
          () =>
            assertCommunityPostTopicsNotMuted(
              candidate,
              communityId,
              { readOnly: false, query: transaction },
              'finalized',
            ),
          { status: 422 },
        )
    },
    undefined,
    'assertCommunityPostTopicsNotMuted',
    { transaction },
  )
}
