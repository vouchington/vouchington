import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { expireEvalCases, repairEvalCaseSources } from '@services/evals/deletion'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function captureEvalExpiry(setId: string, caseCount: number, pageSize: number) {
  const seededRows = { eval_cases: caseCount }
  registerScenarioContract('eval-case-source-repair', {
    seededRows,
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
    () => repairEvalCaseSources(undefined, pageSize),
    undefined,
    'repairEvalCaseSources',
  )
  // Capture executes the DELETE once before EXPLAIN replays it under rollback.
  const expired = 2 * pageSize
  await write(
    `/* seedExpiredEvalCases */
     INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility, source_deleted_at,
       expected_labels, priority, is_required)
     SELECT $1, '{"title":"Archived","body":"Old input"}', 'private',
       CURRENT_TIMESTAMP - INTERVAL '91 days', '{}', 'medium', false
     FROM generate_series(1, $2::integer)`,
    [setId, expired],
  )
  await write('/* analyzeExpiredEvalCases */ ANALYZE eval_cases')
  registerScenarioContract('eval-case-expiry', {
    seededRows: { eval_cases: caseCount + expired },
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
