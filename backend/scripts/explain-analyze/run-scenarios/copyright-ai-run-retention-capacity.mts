import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { deleteExpiredCopyrightAiRunBatch } from '@services/copyright-notices/ai-run-retention'
import { DEFAULT_DATA_RETENTION_CONFIG } from '@services/data-retention/config'
import {
  COPYRIGHT_AI_RUN_TABLES,
  createCopyrightCaseWithAiRunSubjects,
} from '@voucha/test-helpers/copyright-ai-run-fixtures'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const scenario = 'copyright-ai-run-retention-at-cap'
const queryName = 'deleteOldCopyrightAiRunBatch'
const pageSize = DEFAULT_DATA_RETENTION_CONFIG.batch_size
const cutoffId = getMinUuidv7ForDate(new Date('2001-01-01'))
const payloadBearingIds = Array.from({ length: pageSize * 20 }, (_, index) =>
  seedUuidAtTimestamp(Date.UTC(1999, 0, 1), index),
)
const expiredIds = Array.from({ length: pageSize * 10 + 1 }, (_, index) =>
  seedUuidAtTimestamp(Date.UTC(2000, 0, 1), index),
)
const recentIds = Array.from({ length: pageSize * 10 }, (_, index) =>
  seedUuidAtTimestamp(Date.UTC(2002, 0, 1), index),
)
const payloadlessIds = [...expiredIds, ...recentIds]
const deleteIds = expiredIds.slice(0, pageSize)
const survivorIds = [...payloadBearingIds, ...expiredIds.slice(pageSize), ...recentIds]
const fixtureIds = [...payloadBearingIds, ...payloadlessIds]

export async function runCopyrightAiRunRetentionCapacityScenario(): Promise<void> {
  const { appealSubmissionId, counterNoticeSubmissionId } =
    await createCopyrightCaseWithAiRunSubjects()
  const intake = await createParsedCopyrightEmailIntake()
  const fixtures = [
    {
      kind: 'appeal_recommendation',
      table: COPYRIGHT_AI_RUN_TABLES.appeal,
      subjectColumn: 'copyright_notice_submission_id',
      subjectId: appealSubmissionId,
    },
    {
      kind: 'submission_guidance',
      table: COPYRIGHT_AI_RUN_TABLES.guidance,
      subjectColumn: 'copyright_notice_submission_id',
      subjectId: counterNoticeSubmissionId,
    },
    {
      kind: 'email_intake_recommendation',
      table: COPYRIGHT_AI_RUN_TABLES.email,
      subjectColumn: 'copyright_notice_email_intake_id',
      subjectId: intake.id,
    },
  ] as const
  registerScenarioContract(scenario, {
    expectations: [
      // One page selected, one page looked up by identity, one page deleted.
      ...fixtures.map(({ table }) => ({
        kind: 'maxProcessedRows' as const,
        relation: table,
        max: pageSize * 3,
      })),
      {
        kind: 'boundedIndexRead',
        relation: COPYRIGHT_AI_RUN_TABLES.email,
        index: 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__payloadless_id',
        keys: ['id'],
        ctePagedWrite: {
          cte: 'candidates',
          operation: 'Delete',
          targetIndex: 'copyright_notice_email_intake_recommendation_identities_pkey',
          targetIndexes: [
            'copyright_notice_email_intake_recommendation_identities_pkey',
            'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__payloadless_id',
          ],
          targetKey: 'id',
          candidateBound: 'lt',
          optionalSiblingRelation: true,
        },
      },
      { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
    ],
    seededRows: Object.fromEntries(fixtures.map(({ table }) => [table, fixtureIds.length])),
  })
  try {
    await using transaction = await beginTransaction()
    // The global sweep has no scope predicate. The historical IDs isolate this fixture's
    // eligible window from ordinary run traffic in the disposable EXPLAIN database.
    for (const fixture of fixtures) {
      const { rows } = await transaction<{ id: string }>(
        sql`/* checkCopyrightAiRunRetentionWindow */ SELECT id FROM `
          .append(fixture.table)
          .append(sql` WHERE id < ${cutoffId}::uuid LIMIT 1`),
      )
      assert.deepEqual(rows, [])
      await insertPayloadBearingRuns(transaction, fixture, payloadBearingIds)
      await insertRuns(transaction, fixture, payloadlessIds)
      await transaction(`/* analyzeCopyrightAiRunRetentionCapacity */ ANALYZE ${fixture.table}`)
    }

    await runAndCapture(
      scenario,
      async () => {
        for (const { kind } of fixtures)
          assert.equal(
            await deleteExpiredCopyrightAiRunBatch(kind, cutoffId, pageSize, {
              query: transaction,
            }),
            pageSize,
          )
      },
      undefined,
      queryName,
      {
        transaction,
        exactCapturedNames: fixtures.flatMap(() => ['enableCopyrightAiRunRetention', queryName]),
        localSettings: { 'app.copyright_operational_retention': 'on' },
        afterCapture: async () => {
          for (const fixture of fixtures) {
            const { rows } = await transaction<{ id: string }>(
              sql`/* inspectCopyrightAiRunRetentionSurvivors */ SELECT id FROM `
                .append(fixture.table)
                .append(sql` WHERE id = ANY(${fixtureIds}::uuid[]) ORDER BY id`),
            )
            assert.deepEqual(
              rows.map(row => row.id),
              survivorIds,
            )
            // EXPLAIN ANALYZE rolls back each replay. Restore the first page once for both modes.
            await insertRuns(transaction, fixture, deleteIds)
            await transaction(`/* analyzeCopyrightAiRunRetentionReplay */ ANALYZE ${fixture.table}`)
          }
        },
      },
    )
  } finally {
    for (const { table } of fixtures)
      await write(`/* restoreCopyrightAiRunRetentionStats */ ANALYZE ${table}`)
  }
}

async function insertPayloadBearingRuns(
  transaction: TransactionQuery,
  fixture: {
    kind: 'appeal_recommendation' | 'submission_guidance' | 'email_intake_recommendation'
    subjectId: string
  },
  ids: readonly string[],
): Promise<void> {
  // Leading payload-bearing rows older than cutoffId give the partial payloadless index real
  // selectivity under force_generic_plan and verify retention leaves non-null digests untouched.
  const digest = `decode(md5(id::text) || md5(id::text), 'hex')`
  switch (fixture.kind) {
    case 'appeal_recommendation':
      await transaction(
        sql`/* seedCopyrightAiRunRetentionPayloadBearing */
        INSERT INTO copyright_notice_appeal_recommendations (id, copyright_notice_submission_id, input_sha256, prompt_version, model, recommendation, rationale_ciphertext, completed_at)
        SELECT id, ${fixture.subjectId}::uuid, `.append(digest)
          .append(sql`, 'explain-fixture', 'explain-fixture', 'confirm', 'x', CURRENT_TIMESTAMP
        FROM unnest(${ids}::uuid[]) AS fixture(id)`),
      )
      break
    case 'submission_guidance':
      await transaction(
        sql`/* seedCopyrightAiRunRetentionPayloadBearing */
        INSERT INTO copyright_notice_submission_guidance (id, copyright_notice_submission_id, input_sha256, prompt_version, model, guidance_ciphertext, completed_at)
        SELECT id, ${fixture.subjectId}::uuid, `.append(digest)
          .append(sql`, 'explain-fixture', 'explain-fixture', 'x', CURRENT_TIMESTAMP
        FROM unnest(${ids}::uuid[]) AS fixture(id)`),
      )
      break
    case 'email_intake_recommendation':
      await transaction(
        sql`/* seedCopyrightAiRunRetentionPayloadBearing */
        INSERT INTO copyright_notice_email_intake_recommendation_identities (id, copyright_notice_email_intake_id, input_sha256, prompt_version, model, structured_output_ciphertext, completed_at)
        SELECT id, ${fixture.subjectId}::uuid, `.append(digest)
          .append(sql`, 'explain-fixture', 'explain-fixture', 'x', CURRENT_TIMESTAMP
        FROM unnest(${ids}::uuid[]) AS fixture(id)`),
      )
  }
}

async function insertRuns(
  transaction: TransactionQuery,
  fixture: { table: string; subjectColumn: string; subjectId: string },
  ids: readonly string[],
): Promise<void> {
  await transaction(
    sql`/* seedCopyrightAiRunRetentionCapacity */ INSERT INTO `.append(
      `${fixture.table} (id, ${fixture.subjectColumn}, failed_at)`,
    ).append(sql` SELECT id, ${fixture.subjectId}::uuid, CURRENT_TIMESTAMP
        FROM unnest(${ids}::uuid[]) AS fixture(id)`),
  )
}
