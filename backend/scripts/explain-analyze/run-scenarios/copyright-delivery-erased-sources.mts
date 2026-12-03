import { getTransactionClient, type TransactionQuery } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { encodeCursor } from '@modules/pagination'
import { searchRecoverableCopyrightDeliveryIntentIds } from '@services/copyright-notices/delivery-intent-recovery'
import { claimCopyrightDeliveryIntent } from '@services/copyright-notices/delivery-intents'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCopyrightDeliveryErasedSources } from '../seed-data/copyright-delivery-erased-sources.mts'

export async function runCopyrightDeliveryErasedSourceScenarios(
  transaction: TransactionQuery,
  backgroundCount: number,
) {
  const fixture = await seedCopyrightDeliveryErasedSources(transaction)
  const seededRows = {
    ...fixture.seededRows,
    copyright_notice_delivery_work_items:
      fixture.seededRows.copyright_notice_delivery_work_items + backgroundCount,
  }
  const recovery = 'copyright-delivery-recovery-erased-sources'
  const search = 'searchRecoverableCopyrightDeliveryIntentIds'
  registerScenarioContract(recovery, {
    seededRows,
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_copyright_notice_delivery_work_items__recoverable',
          'copyright_notice_email_intake_receipts_pkey',
          'copyright_notice_email_intakes_pkey',
        ],
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: 'copyright_notice_delivery_work_items', max: 114 },
      // The 114 key probes include receipt rows discarded by erased_at.
      { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intake_receipts', max: 114 },
      { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intakes', max: 114 },
    ],
  })
  await runAndCapture(
    recovery,
    async () => {
      const { batchSize } = getCopyrightSweepLimits()
      assert.equal(batchSize, 100)
      const ids = fixture.liveIds.slice(0, batchSize)
      assert.deepEqual(
        await searchRecoverableCopyrightDeliveryIntentIds({
          channel: 'email',
          limit: batchSize,
          query: transaction,
        }),
        {
          results: ids,
          page_info: {
            has_next_page: true,
            start_cursor: encodeCursor({ id: ids[0]! }),
            end_cursor: encodeCursor({ id: ids.at(-1)! }),
          },
        },
      )
    },
    'mixed-sources',
    search,
    { exactCapturedNames: [search], transaction },
  )

  const claim = 'copyright-delivery-claim-erased-sources'
  const claimOperation = 'claimCopyrightDeliveryIntent'
  registerScenarioContract(claim, {
    seededRows,
    allowEmptyResult: true,
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: [
          'copyright_notice_delivery_work_items_pkey',
          'copyright_notice_email_intake_receipts_pkey',
          'copyright_notice_email_intakes_pkey',
        ],
      },
      ...[2, 2, 3].map((max, captureIndex) => ({
        kind: 'maxProcessedRows' as const,
        relation: 'copyright_notice_delivery_work_items',
        max,
        captureIndex,
      })),
      { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intake_receipts', max: 1 },
      { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intakes', max: 1 },
    ],
  })
  const client = getTransactionClient(transaction)
  await runAndCapture(
    claim,
    async () => {
      // Check the real claim, then restore its fixture state before replay.
      await client.query('/* beginDeliveryClaimCapture */ SAVEPOINT delivery_claim_capture')
      assert.equal(
        await claimCopyrightDeliveryIntent(fixture.erasedPendingId, { query: transaction }),
        null,
      )
      assert.equal(
        await claimCopyrightDeliveryIntent(fixture.erasedExpiredId, { query: transaction }),
        null,
      )
      const claimed = await claimCopyrightDeliveryIntent(fixture.liveId, { query: transaction })
      assert.equal(claimed?.id, fixture.liveId)
      assert.ok(claimed.lease_token)
    },
    'mixed-sources',
    claimOperation,
    {
      transaction,
      exactCapturedNames: [claimOperation, claimOperation, claimOperation],
      afterCapture: async () => {
        assert.deepEqual(await fixture.readClaimState(fixture.erasedPendingId), {
          id: fixture.erasedPendingId,
          state: 'pending',
          attempt_count: 0,
          has_lease: false,
        })
        assert.deepEqual(await fixture.readClaimState(fixture.erasedExpiredId), {
          id: fixture.erasedExpiredId,
          state: 'claimed',
          attempt_count: 5,
          has_lease: true,
        })
        assert.deepEqual(await fixture.readClaimState(fixture.liveId), {
          id: fixture.liveId,
          state: 'claimed',
          attempt_count: 1,
          has_lease: true,
        })
        await client.query(
          '/* rollbackDeliveryClaimCapture */ ROLLBACK TO SAVEPOINT delivery_claim_capture',
        )
        await client.query(
          '/* releaseDeliveryClaimCapture */ RELEASE SAVEPOINT delivery_claim_capture',
        )
      },
    },
  )
}
