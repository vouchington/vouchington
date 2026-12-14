import { topicAliasById } from './post-alias-indexes.mts'
import assert from 'node:assert/strict'
import { searchTopHashtags } from '@services/topics/top-hashtags'
import { getTopicsWorkLimit, topicsWorkMaxValues } from '@services/topics/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { withHashtags } from './top-hashtag-capacity.mts'

const scenario = 'top-hashtags-sparse-substring'
const queryName = 'searchTopHashtags'
const fragment = 'overflowneedle'
const pageSize = 100
const inspectedRowCap = topicsWorkMaxValues.top_hashtag_inspected_row_cap

export async function runSparseTopHashtagScenario(): Promise<void> {
  const rankedCount = 100_000
  const postIds = [900, 901, 902].map(index => seedUuid(index, '05'))
  // All ranks tie on content, so UUID order spaces the 150 matches 667 rows apart.
  const aliases = Array.from({ length: rankedCount }, (_, index) => {
    const name = `${index % 667 === 333 ? fragment : 'backgroundhashtag'}${index + 1}`
    return {
      id: seedUuid(7_200_000 + index, 'e3'),
      alias: name,
      authored_token: name,
      post_ids: postIds,
    }
  })
  const expectedIds = aliases
    .filter(alias => alias.alias.startsWith(fragment))
    .map(alias => alias.id)
    .toReversed()
  assert.equal(expectedIds.length, 150)
  await withHashtags(aliases, async (_aliasIds, transaction) => {
    const queryOptions = { query: transaction }
    assert.equal(getTopicsWorkLimit('top_hashtag_inspected_row_cap'), inspectedRowCap)
    registerScenarioContract(scenario, {
      seededRows: { mv_top_hashtags: rankedCount + 1 },
      expectations: [
        { kind: 'maxInputRows', nodeType: 'WindowAgg', max: inspectedRowCap },
        { kind: 'queryBinds', token: 'LIMIT LEAST' },
        topicAliasById,
        { kind: 'maxProcessedRows', relation: 'topic_aliases', max: inspectedRowCap },
        { kind: 'maxBitmapIndexRows', max: 0 },
        { kind: 'noSeqScan', relation: 'topic_aliases' },
        { kind: 'usesIndexes', indexes: ['idx_mv_top_hashtags__ranking'], noSort: true },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const first = await searchTopHashtags({ q: fragment, limit: pageSize }, queryOptions)
        assert.deepEqual(
          first.results.map(row => row.topic_alias_id),
          expectedIds.slice(0, 2),
        )
        assert.equal(first.hasNextPage, true)
        assert.ok(first.endCursor)
        assert.equal(first.endCursor.topic_alias_id, aliases[99_001]?.id)
        const next = await searchTopHashtags(
          { q: fragment, limit: pageSize, after: first.endCursor },
          queryOptions,
        )
        assert.deepEqual(
          next.results.map(row => row.topic_alias_id),
          expectedIds.slice(2, 3),
        )
        assert.equal(next.hasNextPage, true)
        assert.equal(next.endCursor?.topic_alias_id, aliases[98_001]?.id)

        const empty = await searchTopHashtags(
          { q: 'no-sparse-hashtag-match', limit: pageSize },
          queryOptions,
        )
        assert.deepEqual(empty.results, [])
        assert.equal(empty.hasNextPage, true)
        assert.deepEqual(empty.endCursor, first.endCursor)

        const terminal = await searchTopHashtags(
          {
            q: fragment,
            limit: pageSize,
            after: { ...first.endCursor, topic_alias_id: aliases[400]!.id },
          },
          queryOptions,
        )
        assert.deepEqual(
          terminal.results.map(row => row.topic_alias_id),
          expectedIds.slice(-1),
        )
        assert.equal(terminal.hasNextPage, false)
        assert.equal(terminal.endCursor, null)
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName, queryName, queryName, queryName], transaction },
    )
  })
}
