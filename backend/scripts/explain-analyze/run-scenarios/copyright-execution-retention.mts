import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { deleteAttemptBatch } from '@services/copyright-notices/operational-retention-attempt-batch'
import { registerScenarioContract } from '../plan-expectations.mts'
import { withFixtureSavepoint } from './with-fixture-savepoint.mts'
import { runAndCapture } from '../run-support.mts'
import {
  copyrightExecutionCutoff,
  copyrightExecutionLanes,
  copyrightExecutionRows,
  copyrightOperationalSetting,
  executionRelations,
  restoreCopyrightExecutionResults,
  seedCopyrightExecutionRows,
  seedCopyrightExecutionWork,
  type CopyrightExecutionLane,
} from './copyright-execution-retention-fixture.mts'

const markers = [
  'selectExpiredCopyrightExecutionAttempts',
  'deleteExpiredCopyrightExecutionResults',
  'deleteExpiredCopyrightExecutionAttempts',
] as const
const setOperationalRetention = `/* enableCopyrightOperationalRetention */ SET LOCAL ${copyrightOperationalSetting} = 'on'`
const checkMarker = 'checkCopyrightExecutionRetentionSurvivors'

export async function runCopyrightExecutionRetentionScenarios(): Promise<void> {
  // Keep the immutable work-item cohort available for the later form dispatch plans.
  await seedCopyrightExecutionWork()
  try {
    await using query = await beginTransaction()
    const fixture = copyrightExecutionRows()
    for (const lane of copyrightExecutionLanes) {
      // Capture is process-wide, and the lanes share the immutable work-item fixtures.
      await runLane(query, lane, fixture)
    }
  } finally {
    for (const { kind } of copyrightExecutionLanes) {
      const { attempts, results } = executionRelations(kind)
      await write(`/* restoreCopyrightExecutionRetentionStats */ ANALYZE ${attempts}, ${results}`)
    }
  }
}

async function runLane(
  query: TransactionQuery,
  { kind, scenario }: CopyrightExecutionLane,
  { rows, pageIds, eligible }: ReturnType<typeof copyrightExecutionRows>,
): Promise<void> {
  const { attempts, results } = executionRelations(kind)
  const ids = rows.map(row => row.id)
  const deletedIds = eligible.map(row => row.id)
  const deleted = new Set(deletedIds)
  const expected = rows
    .filter(row => !deleted.has(row.id))
    .map(row => ({
      id: row.id,
      has_result: row.finishedAt !== null,
    }))
  await seedCopyrightExecutionRows(query, kind, rows)
  await query(`/* analyzeCopyrightExecutionRetention */ ANALYZE ${attempts}, ${results}`)
  registerScenarioContract(scenario, {
    // Both DELETE statements have no RETURNING clause.
    allowEmptyResult: true,
    seededRows: {
      [attempts]: rows.length,
      [results]: rows.filter(row => row.finishedAt !== null).length,
    },
    expectations: [
      { kind: 'noSeqScan', relation: attempts },
      { kind: 'noSeqScan', relation: results },
      {
        kind: 'maxProcessedRows',
        relation: attempts,
        max: 875,
        captureIndex: 0,
      },
      { kind: 'maxProcessedRows', relation: results, max: 375, captureIndex: 0 },
      { kind: 'usesIndexes', indexes: [`${results}_pkey`], queryContains: `/* ${markers[1]} */` },
      { kind: 'maxProcessedRows', relation: results, max: deletedIds.length, captureIndex: 1 },
      {
        kind: 'usesIndexes',
        indexes: [`${attempts}_pkey`],
        queryContains: `/* ${markers[2]} */`,
      },
      { kind: 'maxProcessedRows', relation: attempts, max: deletedIds.length, captureIndex: 2 },
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(query, async () => {
        await query(setOperationalRetention)
        assert.equal(
          await deleteAttemptBatch(query, kind, pageIds, copyrightExecutionCutoff),
          deletedIds.length,
        )
        const { rows: survivors } = await query<{ id: string; has_result: boolean }>(
          `/* ${checkMarker} */ SELECT attempt.id, result.attempt_id IS NOT NULL AS has_result
         FROM ${attempts} attempt LEFT JOIN ${results} result ON result.attempt_id = attempt.id
         WHERE attempt.id = ANY($1::uuid[]) ORDER BY attempt.id`,
          [ids],
        )
        assert.deepEqual(survivors, expected)
      }),
    undefined,
    markers,
    {
      transaction: query,
      exactCapturedNames: ['enableCopyrightOperationalRetention', ...markers, checkMarker],
      localSettings: { [copyrightOperationalSetting]: 'on' },
      beforeExplain: async ({ text }) => {
        if (text.startsWith(`/* ${markers[2]} */`)) {
          // Match the live third statement: the result DELETE already ran.
          await query(setOperationalRetention)
          await query(
            `/* prepareCopyrightExecutionAttemptReplay */ DELETE FROM ${results}
             WHERE attempt_id = ANY($1::uuid[])`,
            [deletedIds],
          )
        } else {
          await restoreCopyrightExecutionResults(query, kind, eligible)
        }
      },
    },
  )
}
