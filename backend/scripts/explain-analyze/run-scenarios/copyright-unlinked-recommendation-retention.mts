import { copyrightOperationalPageStatement } from '@services/copyright-notices/operational-retention'
import assert from 'node:assert/strict'
import {
  getTransactionClient,
  beginTransaction,
  write,
  type TransactionQuery,
} from '@data-stores/psql'
import { deleteCopyrightEmailRecommendationPage } from '@services/copyright-notices/operational-retention-email-intake-operations'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  checkCrossMonthHistory,
  enableRecommendationRetention,
  recommendationPageSize,
  recommendationRelation,
  recommendationRetentionSetting,
  reviewRelation,
  seedCopyrightUnlinkedRecommendations,
  targetReceipt,
  targetRecommendations,
  targetReview,
  unrelatedRecommendations,
} from './copyright-unlinked-recommendation-fixture.mts'

const marker = 'deleteUnlinkedCopyrightEmailRecommendations'
const scenario = 'copyright-unlinked-email-recommendation-retention-at-cap'

export async function runCopyrightUnlinkedRecommendationRetentionScenario(): Promise<void> {
  try {
    await using query = await beginTransaction()
    await seedCopyrightUnlinkedRecommendations(query)
    await query(`/* analyzeCopyrightUnlinkedRecommendationRetention */
      ANALYZE ${recommendationRelation}, ${reviewRelation}`)
    const { rows } = await query<{ recommendations: number }>(
      `/* countCopyrightUnlinkedRecommendationRetention */
       SELECT COUNT(*)::int AS recommendations FROM ${recommendationRelation}`,
    )
    const pageScenario = 'copyright-unreviewed-email-output-page'
    registerScenarioContract(pageScenario, {
      seededRows: { [recommendationRelation]: rows[0]!.recommendations },
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: ['idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__unreviewed'],
          noSort: true,
        },
        { kind: 'maxProcessedRows', relation: recommendationRelation, max: recommendationPageSize },
        {
          kind: 'boundedIndexRead',
          relation: recommendationRelation,
          index: 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__unreviewed',
          keys: ['id'],
          uuidRangePage: true,
        },
      ],
    })
    await runAndCapture(
      pageScenario,
      async () => {
        const upper = targetRecommendations.at(-1)!
        const page = await query<{ id: string }>(
          copyrightOperationalPageStatement(
            'email_recommendation_outputs',
            targetRecommendations[0]!,
            upper,
            upper,
            recommendationPageSize,
          ),
        )
        assert.deepEqual(
          page.rows.map(row => row.id),
          targetRecommendations.slice(1, recommendationPageSize + 1),
        )
      },
      undefined,
      'scanCopyrightUnreviewedEmailOutputs',
      { transaction: query },
    )
    registerScenarioContract(scenario, {
      allowEmptyResult: true, // The UPDATE has no RETURNING clause.
      seededRows: { [recommendationRelation]: rows[0]!.recommendations },
      expectations: [
        { kind: 'noSeqScan', relation: recommendationRelation },
        // The candidate sort can read all 502 owned fixture rows; the update visits 500 IDs.
        {
          kind: 'maxProcessedRows',
          relation: recommendationRelation,
          max: recommendationPageSize * 2 + 2,
        },
        {
          kind: 'boundedIndexRead',
          relation: recommendationRelation,
          index: 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__intake_output',
          keys: ['copyright_notice_email_intake_id'],
          ctePagedWrite: {
            cte: 'page',
            operation: 'Update',
            targetIndex: 'copyright_notice_email_intake_recommendation_identities_pkey',
            targetIndexes: [
              'copyright_notice_email_intake_recommendation_identities_pkey',
              'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__unreviewed',
            ],
            targetKey: 'id',
            candidateBound: 'eq',
          },
        },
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
          await deleteCopyrightEmailRecommendationPage(
            query,
            targetReceipt,
            recommendationPageSize,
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
            await deleteCopyrightEmailRecommendationPage(
              query,
              targetReceipt,
              recommendationPageSize,
            ),
            2,
          )
          await checkSurvivors(query, [])
          assert.equal(
            await deleteCopyrightEmailRecommendationPage(
              query,
              targetReceipt,
              recommendationPageSize,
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
      `/* restoreCopyrightUnlinkedRecommendationRetentionStats */ ANALYZE ${recommendationRelation}, ${reviewRelation}`,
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
     SELECT ARRAY(SELECT id FROM ${recommendationRelation} WHERE id = ANY($1::uuid[]) AND structured_output_ciphertext IS NOT NULL
         ORDER BY id) AS recommendations,
       (SELECT copyright_notice_email_intake_recommendation_id FROM ${reviewRelation}
        WHERE id = $2 AND copyright_notice_email_intake_id = $3) AS reviewed_id,
       (SELECT review_decision FROM copyright_notice_email_intakes WHERE id = $3) AS receipt_decision,
       (SELECT structured_output_ciphertext FROM ${recommendationRelation}
        WHERE copyright_notice_email_intake_id = $3 AND is_retained_for_review) AS ciphertext`,
    [[...targetRecommendations.slice(1), ...unrelatedRecommendations], targetReview, targetReceipt],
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
