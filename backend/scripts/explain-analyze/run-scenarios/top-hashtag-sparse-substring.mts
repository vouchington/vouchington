import assert from 'node:assert/strict'
import { searchTopHashtags } from '@services/topics/top-hashtags'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { withHashtags } from './top-hashtag-capacity.mts'

const scenario = 'top-hashtags-sparse-substring'
const queryName = 'searchTopHashtags'
const fragment = 'overflowneedle'
const pageSize = 100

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
  await withHashtags(aliases, async () => {
    registerScenarioContract(scenario, {
      seededRows: { mv_top_hashtags: rankedCount + 1 },
      expectations: [
        // The first page reads through the 101st hit. The continuation reads to the end.
        ...[66_985, 33_683].flatMap((max, captureIndex) => [
          { kind: 'maxProcessedRows' as const, relation: 'mv_top_hashtags', max, captureIndex },
          { kind: 'maxProcessedRows' as const, relation: 'topic_aliases', max, captureIndex },
        ]),
        { kind: 'maxBitmapIndexRows', max: 0 },
        { kind: 'noSeqScan', relation: 'mv_top_hashtags' },
        { kind: 'noSeqScan', relation: 'topic_aliases' },
        { kind: 'usesIndexes', indexes: ['idx_mv_top_hashtags__ranking'], noSort: true },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const first = await searchTopHashtags({ q: fragment, limit: pageSize })
        assert.deepEqual(
          first.results.map(row => row.topic_alias_id),
          expectedIds.slice(0, pageSize),
        )
        assert.equal(first.hasNextPage, true)
        const next = await searchTopHashtags({
          q: fragment,
          limit: pageSize,
          after: first.results.at(-1)!,
        })
        assert.deepEqual(
          next.results.map(row => row.topic_alias_id),
          expectedIds.slice(pageSize),
        )
        assert.equal(next.hasNextPage, false)
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName, queryName] },
    )
  })
}
