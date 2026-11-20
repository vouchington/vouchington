import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import {
  REFERRAL_LINK_SOURCE_COUNT,
  seedTopicMergePreflightReferenceData,
  seedTopicMergePriorityFixture,
} from './topic-merge-preflight-references.mts'
import { vacuumFixtureAllVisible } from './vacuum-all-visible.mts'

const compareUuid = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const SYNTHETIC_COUNTRY_CODES = ['X', 'Y', 'Z'].flatMap(prefix =>
  Array.from({ length: 26 }, (_, offset) => `${prefix}${String.fromCharCode(65 + offset)}`),
)

export async function seedTopicMergePreflightCapacityFixture(limit: number) {
  const cohort = `explain-merge-preflight-${randomUUID()}`
  const actor = (
    await write<{ id: string }>(
      '/* findExplainTopicMergePreflightActor */ SELECT id FROM users ORDER BY id LIMIT 1',
    )
  ).rows[0]
  assert.ok(actor)
  const { rows: insertedCountries } = await write<{ id: number }>(
    `/* seedExplainTopicMergePreflightCountries */
      INSERT INTO countries (code, name)
      SELECT code, 'Explain Country ' || code FROM unnest($1::text[]) AS input(code)
      ON CONFLICT (code) DO NOTHING RETURNING id`,
    [SYNTHETIC_COUNTRY_CODES],
  )
  const insertedCountryIds = insertedCountries.map(row => row.id)
  const { rows: allCountries } = await write<{ id: number }>(
    `/* readExplainTopicMergePreflightCountries */ SELECT id FROM countries ORDER BY id LIMIT $1::int`,
    [limit + 20],
  )
  const countryIds = allCountries.map(row => row.id)
  assert.ok(countryIds.length >= limit + 1)

  const hostname = (
    await write<{ id: string }>(
      `/* seedExplainTopicMergePreflightHostname */ INSERT INTO url_hostnames (hostname) VALUES ($1) RETURNING id`,
      [`${cohort}.example.com`],
    )
  ).rows[0]
  assert.ok(hostname)
  const { rows: urlRows } = await write<{ id: string }>(
    `/* seedExplainTopicMergePreflightUrls */
      INSERT INTO urls (url, hostname_id, pathname, search_params)
      SELECT 'https://' || $1 || '/p/' || entry.n, $2::uuid, '/p/' || entry.n, '{}'::jsonb
      FROM generate_series(1, $3::int) AS entry(n) RETURNING id`,
    [`${cohort}.example.com`, hostname.id, Math.max(limit + 1, REFERRAL_LINK_SOURCE_COUNT)],
  )
  const urlIds = urlRows.map(row => row.id)

  const bgCount = 52
  const { rows: topicRows } = await write<{ id: string; topic_type: string }>(
    `/* seedExplainTopicMergePreflightTopics */
      INSERT INTO topics (name, slug, topic_type, created_via, gemini_embedding_2_content_sha256, bedrock_nova_multimodal_v1_content_sha256)
      SELECT $1 || '-' || lpad(entry.n::text, 4, '0'), $1 || '-' || lpad(entry.n::text, 4, '0'),
        CASE
          WHEN entry.n <= $2::int THEN 'referral_program'::topic_types
          WHEN entry.n <= $2::int + 22 THEN 'rewards_program'::topic_types
          ELSE 'topic'::topic_types
        END, 'system', decode(repeat('00', 32), 'hex'), decode(repeat('00', 32), 'hex')
      FROM generate_series(1, $2::int + 160) AS entry(n) RETURNING id, topic_type`,
    [cohort, bgCount],
  )
  const topicIds = topicRows.map(row => row.id)
  const refTopics = topicRows.filter(r => r.topic_type === 'referral_program').map(r => r.id)
  const rewTopics = topicRows.filter(r => r.topic_type === 'rewards_program').map(r => r.id)
  const plainTopics = topicRows
    .filter(r => r.topic_type === 'topic')
    .map(r => r.id)
    .toSorted(compareUuid)
  const [refSource, refDestination, ...refBackground] = refTopics
  const [rewSource, rewDestination, ...rewBackground] = rewTopics
  const retTopics = plainTopics.slice(0, 22)
  const [retSource, retDestination, ...retBackground] = retTopics
  const [prioSource, prioDestination, ...prioRest] = plainTopics.slice(22)
  assert.ok(refSource && refDestination && rewSource && rewDestination)
  assert.ok(retSource && retDestination && prioSource && prioDestination)

  const individualIds: string[] = []
  const ruleSetIds: string[] = []
  let operationId: string | undefined

  const cleanup = async () => {
    if (operationId)
      await write(
        `/* cleanupExplainTopicMergePriorityOperation */ DELETE FROM topic_merge_operations WHERE id = $1::uuid`,
        [operationId],
      )
    await write(
      `/* cleanupExplainTopicMergePreflightTopics */
        WITH removed AS (DELETE FROM topics WHERE id = ANY($1::uuid[]) RETURNING id)
        DELETE FROM retained_topic_identities identity USING removed WHERE identity.id = removed.id`,
      [topicIds],
    )
    if (ruleSetIds.length > 0)
      await write(
        `/* cleanupExplainTopicMergePreflightRuleSets */ DELETE FROM referral_program_link_validation_rule_sets WHERE id = ANY($1::uuid[])`,
        [ruleSetIds],
      )
    if (individualIds.length > 0)
      await write(
        `/* cleanupExplainTopicMergePreflightIndividuals */ DELETE FROM individuals WHERE id = ANY($1::uuid[])`,
        [individualIds],
      )
    await write(
      `/* cleanupExplainTopicMergePreflightUrls */ DELETE FROM urls WHERE id = ANY($1::uuid[])`,
      [urlIds],
    )
    await write(
      `/* cleanupExplainTopicMergePreflightHostname */ DELETE FROM url_hostnames WHERE id = $1::uuid`,
      [hostname.id],
    )
    if (insertedCountryIds.length > 0)
      await write(
        `/* cleanupExplainTopicMergePreflightCountries */ DELETE FROM countries WHERE id = ANY($1::smallint[])`,
        [insertedCountryIds],
      )
  }

  try {
    await write(
      `/* seedExplainTopicMergePreflightRefSubtypes */ INSERT INTO referral_program_topics (topic_id) SELECT id FROM unnest($1::uuid[]) AS input(id)`,
      [refTopics],
    )
    await write(
      `/* seedExplainTopicMergePreflightRewSubtypes */ INSERT INTO rewards_program_topics (topic_id) SELECT id FROM unnest($1::uuid[]) AS input(id)`,
      [rewTopics],
    )
    await write(
      `/* seedExplainTopicMergePreflightRetSubtypes */ INSERT INTO retailer_topics (topic_id) SELECT id FROM unnest($1::uuid[]) AS input(id)`,
      [retTopics],
    )
    const refs = await seedTopicMergePreflightReferenceData({
      actorId: actor.id,
      cohort,
      limit,
      urlIds,
      countryIds,
      refSource,
      refDestination,
      refBackground,
      rewSource,
      rewDestination,
      rewBackground,
      retSource,
      retDestination,
      retBackground,
      individualIds,
      ruleSetIds,
    })

    const priority = await seedTopicMergePriorityFixture({
      actorId: actor.id,
      limit,
      prioSource,
      prioDestination,
      prioRest,
    })
    operationId = priority.operationId

    await vacuumFixtureAllVisible('topic-merge-preflight', [
      'user_referral_program_links',
      'individual_rewards_program_point_valuations',
      'retailer_countries',
      'referral_program_topic_link_validation_rule_sets',
      'relation__topic__category__topic',
      'topics',
    ])
    const priorityTopicIds = [prioSource, prioDestination, ...prioRest]
      .slice(0, limit + 5)
      .toSorted(compareUuid)
    return {
      cleanup,
      refSource,
      refDestination,
      rewSource,
      rewDestination,
      retSource,
      retDestination,
      prioSource,
      prioDestination,
      priorityTopicIds,
      ...refs,
      ...priority,
    }
  } catch (err) {
    await cleanup()
    throw err
  }
}
