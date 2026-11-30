import assert from 'node:assert/strict'
import { searchTopHashtags } from '@services/topics/top-hashtags'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { type HashtagFixture, withHashtags } from './top-hashtag-capacity.mts'

const scenario = 'top-hashtags-common-fragment'
const queryName = 'searchTopHashtags'
const pageSize = 100

export async function runCommonTopHashtagScenario(): Promise<void> {
  const rankedCount = 12_000
  const postIds = [900, 901, 902].map(index => seedUuid(index, '05'))
  const aliases: HashtagFixture[] = Array.from({ length: rankedCount + 5000 }, (_, index) => ({
    id: seedUuid(7_060_000 + index, 'e3'),
    alias: `commontag-aliaswide-${index + 1}`,
    authored_token: `commontag-authored-${index + 1}`,
    post_ids: index < rankedCount ? postIds : [],
  }))
  await withHashtags(aliases, async aliasIds => {
    // Every ranked alias ties on the three content keys. The final UUID key decides the page.
    const expectedIds = aliasIds.slice(0, rankedCount).toReversed()
    registerScenarioContract(scenario, {
      seededRows: { mv_top_hashtags: rankedCount + 1 },
      expectations: [
        // The overflowing spelling probe stops at 102 matches. The ranked walk adds 102
        // rows and alias lookups on the first page and 101 on the continuation.
        ...(
          [
            [204, 102],
            [203, 101],
            [102, 204],
            [101, 203],
          ] as const
        ).flatMap(([ranked, live], captureIndex) => [
          {
            kind: 'maxProcessedRows' as const,
            relation: 'mv_top_hashtags',
            max: ranked,
            captureIndex,
          },
          { kind: 'maxProcessedRows' as const, relation: 'topic_aliases', max: live, captureIndex },
        ]),
        { kind: 'maxBitmapIndexRows', max: 0 },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
        { kind: 'noSeqScan', relation: 'mv_top_hashtags' },
        { kind: 'noSeqScan', relation: 'topic_aliases' },
        { kind: 'usesIndexes', indexes: ['idx_mv_top_hashtags__ranking'] },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        for (const q of ['commontag', 'aliaswide']) {
          const first = await searchTopHashtags({ q, limit: pageSize })
          assert.deepEqual(
            first.results.map(row => row.topic_alias_id),
            expectedIds.slice(0, pageSize),
          )
          assert.equal(first.hasNextPage, true)
          const second = await searchTopHashtags({
            q,
            limit: pageSize,
            after: first.results.at(-1)!,
          })
          assert.deepEqual(
            second.results.map(row => row.topic_alias_id),
            expectedIds.slice(pageSize, pageSize * 2),
          )
          assert.equal(second.hasNextPage, true)
        }
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName, queryName, queryName, queryName] },
    )
  })
}
