import assert from 'node:assert/strict'
import {
  getTransactionClient,
  beginTransaction,
  write,
  type TransactionQuery,
} from '@data-stores/psql'
import { deleteChildPage } from '@services/copyright-notices/operational-retention-email-intake-operations'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  crossMonthReceipt,
  crossMonthRecommendations,
  enableRecommendationRetention,
  recommendationPageSize,
  recommendationRelation,
  recommendationRetentionSetting,
  retainedRecommendationRelation,
  reviewRelation,
  seedCopyrightUnlinkedRecommendations,
  targetReceipt,
  targetRecommendations,
  targetReview,
  unrelatedRecommendations,
} from './copyright-unlinked-recommendation-fixture.mts'

const marker = 'deleteUnlinkedCopyrightEmailRecommendations'
const identityRelation = 'copyright_notice_email_intake_recommendation_identities'
const scenario = 'copyright-unlinked-email-recommendation-retention-at-cap'

export async function runCopyrightUnlinkedRecommendationRetentionScenario(): Promise<void> {
  try {
    await using query = await beginTransaction()
    await seedCopyrightUnlinkedRecommendations(query)
    await query(`/* analyzeCopyrightUnlinkedRecommendationRetention */
      ANALYZE ${recommendationRelation}, ${identityRelation}, ${reviewRelation}`)
    const { rows } = await query<{ recommendations: number }>(
      `/* countCopyrightUnlinkedRecommendationRetention */
       SELECT COUNT(*)::int AS recommendations FROM ${recommendationRelation}`,
    )
    registerScenarioContract(scenario, {
      allowEmptyResult: true, // DELETE has no RETURNING clause.
      seededRows: {
        [recommendationRelation]: rows[0]!.recommendations,
      },
      expectations: [
        { kind: 'singleLeaf', parent: recommendationRelation },
        { kind: 'noSeqScan', relation: recommendationRelation },
        // The candidate sort can read all 502 owned fixture rows; deletion visits 500 IDs.
        {
          kind: 'maxProcessedRows',
          relation: recommendationRelation,
          max: recommendationPageSize * 2 + 2,
        },
        { kind: 'maxProcessedRows', relation: identityRelation, max: 2 },
        { kind: 'maxInputRows', nodeType: 'Sort', max: recommendationPageSize * 2 + 2 },
      ],
    })
    await query(enableRecommendationRetention)
    const client = getTransactionClient(query)
    await runAndCapture(
      scenario,
      async () => {
        await client.query(
          '/* beginCopyrightUnlinkedRecommendationRetentionWrite */ SAVEPOINT observed_unlinked_recommendation',
        )
        assert.equal(
          await deleteChildPage(
            query,
            targetReceipt,
            recommendationPageSize,
            recommendationRelation,
          ),
          recommendationPageSize,
        )
      },
      undefined,
      marker,
      {
        exactCapturedNames: [marker],
        transaction: query,
        localSettings: { [recommendationRetentionSetting]: 'on' },
        afterCapture: async () => {
          await checkSurvivors(query, targetRecommendations.slice(-2))
          assert.equal(
            await deleteChildPage(
              query,
              targetReceipt,
              recommendationPageSize,
              recommendationRelation,
            ),
            2,
          )
          await checkSurvivors(query, [])
          assert.equal(
            await deleteChildPage(
              query,
              targetReceipt,
              recommendationPageSize,
              recommendationRelation,
            ),
            0,
          )
          await checkCrossMonthHistory(query)
          await client.query(
            '/* rollbackCopyrightUnlinkedRecommendationRetentionWrite */ ROLLBACK TO SAVEPOINT observed_unlinked_recommendation',
          )
          await client.query(
            '/* releaseCopyrightUnlinkedRecommendationRetentionWrite */ RELEASE SAVEPOINT observed_unlinked_recommendation',
          )
        },
      },
    )
  } finally {
    await write(
      `/* restoreCopyrightUnlinkedRecommendationRetentionStats */ ANALYZE ${recommendationRelation}, ${identityRelation}, ${reviewRelation}`,
    )
  }
}

async function checkSurvivors(query: TransactionQuery, expected: string[]): Promise<void> {
  const { rows } = await query<{
    recommendations: string[]
    reviewed_id: string | null
    receipt_decision: string | null
    ciphertext: string | null
  }>(
    `/* checkCopyrightUnlinkedRecommendationRetention */
     SELECT ARRAY(SELECT id FROM ${recommendationRelation} WHERE id = ANY($1::uuid[]) ORDER BY id) AS recommendations,
       (SELECT copyright_notice_email_intake_recommendation_id FROM ${reviewRelation}
        WHERE id = $2 AND copyright_notice_email_intake_receipt_id = $3) AS reviewed_id,
       (SELECT review_decision FROM copyright_notice_email_intake_receipts WHERE id = $3) AS receipt_decision,
       (SELECT structured_output_ciphertext FROM ${retainedRecommendationRelation}
        WHERE copyright_notice_email_intake_receipt_id = $3) AS ciphertext`,
    [[...targetRecommendations, ...unrelatedRecommendations], targetReview, targetReceipt],
  )
  assert.deepEqual(rows, [
    {
      recommendations: [...expected, ...unrelatedRecommendations],
      reviewed_id: targetRecommendations[0],
      receipt_decision: 'rejected',
      ciphertext: 'synthetic-ciphertext',
    },
  ])
}

async function checkCrossMonthHistory(query: TransactionQuery): Promise<void> {
  assert.equal(await deleteChildPage(query, crossMonthReceipt, 1, recommendationRelation), 1)
  const { rows: continuation } = await query<{ id: string }>(
    `/* checkCopyrightUnlinkedCrossMonthContinuation */
     SELECT id FROM ${recommendationRelation}
     WHERE copyright_notice_email_intake_id = $1 ORDER BY id`,
    [crossMonthReceipt],
  )
  assert.deepEqual(
    continuation.map(row => row.id),
    crossMonthRecommendations.slice(1),
  )
  assert.equal(await deleteChildPage(query, crossMonthReceipt, 1, recommendationRelation), 1)
  assert.equal(await deleteChildPage(query, crossMonthReceipt, 1, recommendationRelation), 1)
  assert.equal(await deleteChildPage(query, crossMonthReceipt, 1, recommendationRelation), 0)
  const { rows } = await query<{ reviewed_id: string; ciphertext: string }>(
    `/* checkCopyrightUnlinkedCrossMonthSurvivor */
     SELECT copyright_notice_email_intake_recommendation_id AS reviewed_id,
       structured_output_ciphertext AS ciphertext
     FROM ${retainedRecommendationRelation} WHERE copyright_notice_email_intake_receipt_id = $1`,
    [crossMonthReceipt],
  )
  assert.deepEqual(rows, [
    { reviewed_id: crossMonthRecommendations[0], ciphertext: 'synthetic-ciphertext' },
  ])
}
