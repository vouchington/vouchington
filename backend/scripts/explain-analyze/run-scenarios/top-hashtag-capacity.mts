import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { searchTopHashtags } from '@services/topics/top-hashtags'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

const scenario = 'top-hashtags-at-cap'
const queryName = 'searchTopHashtags'
// Preserve main's ordered-walk regression check on this small corpus. The sparse scenario
// exercises the larger view with the planner's default scan and sort settings.
const rankingWalk = { localSettings: { enable_seqscan: 'off', enable_sort: 'off' } }
const pageSize = 100
const query = 'capacityhashtag'
const cleanupBatchSize = 1_000

export type HashtagFixture = {
  id: string
  alias: string
  authored_token: string
  post_ids: string[]
}

// Three aliases tie through the latest-content keys across the page boundary. The remaining
// aliases draw from distinct recent posts so the materialized view has a realistic rank spread.
const lastRank = 98
const selectiveMatches = pageSize + 1
const selectiveAliases: HashtagFixture[] = Array.from(
  { length: selectiveMatches + 500 },
  (_alias, index) => {
    const matches = index < selectiveMatches
    const name = `${matches ? query : 'backgroundhashtag'}${index + 1}`
    const firstPost = matches ? 1000 + Math.min(index, lastRank) * 3 : 1400 + index * 3
    return {
      id: seedUuid(7_020_000 + index, 'e3'),
      alias: name,
      authored_token: name,
      post_ids: Array.from({ length: 3 }, (_, offset) => seedUuid(firstPost + offset, '05')),
    }
  },
)

async function seedHashtags(aliases: readonly HashtagFixture[], aliasIds: string[]): Promise<void> {
  const fixture = JSON.stringify(aliases)
  await using transaction = await beginTransaction()
  await transaction(
    `/* seedTopHashtagCapacityAliases */ INSERT INTO topic_aliases (id, alias)
    SELECT id, alias FROM jsonb_to_recordset($1::jsonb) AS fixture(id uuid, alias text)`,
    [fixture],
  )
  await transaction(
    `/* seedTopHashtagCapacityOccurrences */ INSERT INTO post_topic_alias_sources
      (post_id, topic_alias_id, contributor_user_id, source, authored_token)
    SELECT post.id, fixture.id, post.created_by_id, 'explicit', fixture.authored_token
    FROM jsonb_to_recordset($1::jsonb) AS fixture(id uuid, authored_token text, post_ids uuid[])
    CROSS JOIN LATERAL unnest(fixture.post_ids) AS occurrence(post_id)
    JOIN posts post ON post.id = occurrence.post_id`,
    [fixture],
  )
  await transaction(
    `/* seedTopHashtagCapacityRelations */ INSERT INTO relation__post__category__topic_alias
      (subject_id, object_id, created_by_id, votes_score_up)
    SELECT post_id, topic_alias_id, contributor_user_id, 1
    FROM post_topic_alias_sources WHERE topic_alias_id = ANY($1::uuid[])`,
    [aliasIds],
  )
  await transaction.commit()
}

async function refreshHashtags(): Promise<void> {
  // The sparse fixture changes the alias distribution in both child tables. With stale stats
  // the generic cascade plan can scan the whole post relation for each deleted alias.
  await write(`/* analyzeTopHashtagCapacityInputs */
    ANALYZE topic_aliases, post_topic_alias_sources, relation__post__category__topic_alias`)
  await write('/* refreshTopHashtagCapacity */ REFRESH MATERIALIZED VIEW mv_top_hashtags')
  await write('/* analyzeTopHashtagCapacity */ ANALYZE mv_top_hashtags')
}

export async function withHashtags(
  aliases: readonly HashtagFixture[],
  run: (aliasIds: string[]) => Promise<void>,
): Promise<void> {
  const aliasIds = aliases.map(alias => alias.id)
  await seedHashtags(aliases, aliasIds)
  try {
    await refreshHashtags()
    await run(aliasIds)
  } finally {
    // Deleting each alias runs foreign-key checks. Keep each cleanup statement bounded even
    // when the scenario seeds 100,000 aliases.
    for (let offset = 0; offset < aliasIds.length; offset += cleanupBatchSize) {
      const batch = aliasIds.slice(offset, offset + cleanupBatchSize)
      await using transaction = await beginTransaction()
      await transaction(
        '/* deleteTopHashtagCapacitySources */ DELETE FROM post_topic_alias_sources WHERE topic_alias_id = ANY($1::uuid[])',
        [batch],
      )
      await transaction(
        '/* deleteTopHashtagCapacityRelations */ DELETE FROM relation__post__category__topic_alias WHERE object_id = ANY($1::uuid[])',
        [batch],
      )
      await transaction(
        '/* deleteTopHashtagCapacityAliases */ DELETE FROM topic_aliases WHERE id = ANY($1::uuid[])',
        [batch],
      )
      await transaction.commit()
    }
    await refreshHashtags()
  }
}

export async function runTopHashtagCapacityScenario(): Promise<void> {
  await withHashtags(selectiveAliases, async aliasIds => {
    const expectedIds = [
      ...aliasIds.slice(0, lastRank),
      ...aliasIds.slice(lastRank, selectiveMatches).toReversed(),
    ]
    registerScenarioContract(scenario, {
      seededRows: { mv_top_hashtags: aliasIds.length + 1 },
      expectations: [
        // The tied continuation visits 501 ranked rows before reaching its one remaining match.
        { kind: 'maxProcessedRows', relation: 'mv_top_hashtags', max: 501 },
        { kind: 'maxProcessedRows', relation: 'topic_aliases', max: 501 },
        { kind: 'noSeqScan', relation: 'topic_aliases' },
        { kind: 'noSeqScan', relation: 'mv_top_hashtags' },
        {
          kind: 'usesIndexes',
          indexes: ['idx_mv_top_hashtags__ranking'],
          noSort: true,
        },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const first = await searchTopHashtags({ q: query, limit: pageSize })
        assert.deepEqual(
          first.results.map(row => row.topic_alias_id),
          expectedIds.slice(0, pageSize),
        )
        assert.equal(first.hasNextPage, true)
        const after = first.endCursor
        assert.ok(after)
        assert.equal(after.topic_alias_id, first.results.at(-1)?.topic_alias_id)
        assert.equal(after.item_count, 3)
        assert.equal(after.latest_content_id, seedUuid(1000 + lastRank * 3, '05'))
        const next = await searchTopHashtags({ q: query, limit: pageSize, after })
        assert.deepEqual(
          next.results.map(row => row.topic_alias_id),
          expectedIds.slice(pageSize),
        )
        assert.equal(next.hasNextPage, false)
        assert.equal(next.endCursor, null)
      },
      undefined,
      queryName,
      { ...rankingWalk, exactCapturedNames: [queryName, queryName] },
    )
  })
}
