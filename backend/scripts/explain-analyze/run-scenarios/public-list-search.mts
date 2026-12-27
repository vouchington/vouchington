import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { searchPublicLists } from '@services/lists/search-public'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { SEEDED_ROWS_BY_RELATION } from '../plan-seeded-rows.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

const SCENARIO_ID = 'search-public-lists'
const QUERY_NAME = 'searchPublicLists'
const PAGE_LIMIT = 25
const LIST_COUNT = 4_000

export async function runPublicListSearchScenario(): Promise<void> {
  const lists = Array.from({ length: LIST_COUNT }, (_, index) => ({
    id: seedUuid(7_100_000 + index, '34'),
    owner_id: seedUuid(10_000 + (index % 160), '01'),
    name:
      index % 100 === 0
        ? `Harbor guide ${index}`
        : index % 8 === 1
          ? `Weekend reading ${index}`
          : `Capacity fixture ${index}`,
    visibility: index % 3 === 0 ? 'private' : index % 3 === 1 ? 'public' : 'unlisted',
    removed: index % 13 === 0,
  }))
  const publicMatches = (word: string) =>
    lists.filter(list => !list.removed && list.visibility === 'public' && list.name.includes(word))
  const rare = publicMatches('Harbor')
  const broad = publicMatches('reading')
  try {
    await using transaction = await beginTransaction()
    await transaction(sql`/* seedPublicListSearch */
      INSERT INTO user_lists (id, created_via, owner_user_id, name, visibility, removed_at)
      SELECT list.id, 'system', list.owner_id, list.name, list.visibility,
        CASE WHEN list.removed THEN CURRENT_TIMESTAMP END
      FROM jsonb_to_recordset(${JSON.stringify(lists)}::jsonb)
        AS list(id uuid, owner_id uuid, name text, visibility list_visibilities, removed boolean)
    `)
    // A bulk insert leaves new entries outside the index tree, which vacuum would move in.
    await transaction(
      `/* mergePublicListNameIndex */ SELECT gin_clean_pending_list('idx_user_lists__public_name_trgm')`,
    )
    await transaction('/* analyzePublicListSearch */ ANALYZE user_lists')
    registerScenarioContract(SCENARIO_ID, {
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_user_lists__public_name_trgm'] },
        { kind: 'noSeqScan', relation: 'user_lists' },
        // Only the public matches of each word are read.
        {
          kind: 'maxProcessedRows',
          relation: 'user_lists',
          captureIndex: 3,
          max: rare.length,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'user_lists',
          captureIndex: 4,
          max: broad.length,
        },
      ],
      seededRows: { user_lists: (SEEDED_ROWS_BY_RELATION.user_lists ?? 0) + lists.length },
    })
    await runAndCapture(
      SCENARIO_ID,
      async () => {
        const options = { limit: PAGE_LIMIT, viewerId: seedUuid(0, '01'), query: transaction }
        for (const prefix of ['h', 'ha', 'har']) {
          const matches = await searchPublicLists(prefix, options)
          assert.ok(rare.every(list => matches.some(row => row.id === list.id)))
        }
        const rareResults = await searchPublicLists('harbor guide', options)
        assert.ok(rareResults.length > 0)
        assert.ok(rareResults.every(result => rare.some(list => list.id === result.id)))
        const broadResults = await searchPublicLists('reading', options)
        assert.equal(broadResults.length, PAGE_LIMIT)
      },
      undefined,
      QUERY_NAME,
      { exactCapturedNames: Array.from({ length: 5 }, () => QUERY_NAME), transaction },
    )
  } finally {
    await write('/* analyzeAfterPublicListSearch */ ANALYZE user_lists')
  }
}
