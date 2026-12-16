import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { expireEvalCases, repairEvalCaseSources } from '@services/evals/deletion'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function captureEvalExpiry(
  setId: string,
  itemId: string,
  caseCount: number,
  pageSize: number,
) {
  // Both captures execute once before EXPLAIN. Leave ten full pages in each
  // partial index beyond the page consumed by that first execution.
  const perBacklog = 11 * pageSize
  const { rowCount } = await write(
    `/* seedEvalExpiryBacklogs */
     INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility,
       source_rss_feed_item_id, source_deleted_at, expected_labels, priority, is_required)
     SELECT $1, '{"title":"Archived","body":"Frozen input"}', 'private',
       CASE WHEN NOT expired THEN $2::uuid END,
       CASE WHEN expired THEN CURRENT_TIMESTAMP - INTERVAL '91 days' END,
       '{}', 'medium', false
     FROM generate_series(1, $3::integer) CROSS JOIN (VALUES (true), (false)) AS backlog(expired)`,
    [setId, itemId, perBacklog],
  )
  assert.equal(rowCount, 2 * perBacklog)
  await write(`/* resetEvalRepairPosition */
    UPDATE eval_case_repair_cursors SET cursor_case_id = NULL WHERE is_singleton`)
  await write('/* analyzeEvalExpiryBacklogs */ ANALYZE eval_cases')
  const population = caseCount + rowCount
  registerScenarioContract('eval-case-source-repair', {
    seededRows: { eval_cases: population },
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_eval_cases__unmarked'],
        noSort: true,
        maxRows: pageSize,
      },
    ],
  })
  await runAndCapture(
    'eval-case-source-repair',
    async () => {
      assert(await repairEvalCaseSources())
    },
    undefined,
    'repairEvalCaseSources',
  )
  registerScenarioContract('eval-case-expiry', {
    seededRows: { eval_cases: population - pageSize },
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_eval_cases__expiry'], noSort: true, maxRows: pageSize },
    ],
  })
  await runAndCapture(
    'eval-case-expiry',
    async () => {
      assert.equal(await expireEvalCases(), pageSize)
    },
    undefined,
    'expireEvalCases',
  )
}
