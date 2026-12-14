import { createHash, randomUUID } from 'node:crypto'
import { createTestMembership, createTestSku, createTestUser } from '@voucha/test-helpers'
import {
  countFiscalLedgerChildren,
  createCompletedFiscalLedgerOperation,
} from '@voucha/test-helpers/payment-ledger-kinds-retention'
import { paymentLedgerRecordExists } from '@voucha/test-helpers/payment-ledger-retention'
import { countReversalCaseRetentionRows } from '@voucha/test-helpers/payment-reversal-case-retention'
import {
  acquireHistoryRetentionSweepTestLock,
  readRemainingHistoryIds,
} from '@voucha/test-helpers/history-retention-reads'
import { createHistoryRetentionWindow } from '@voucha/test-helpers/history-retention-seeds'
import {
  readRemainingLineageBindingIds,
  seedLineageBindingRefundAttribution,
  seedReleasedLineageBindings,
} from '@voucha/test-helpers/membership-lineage-retention'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { psql } from '@queues/psql/queues'
import type { PsqlRetentionJobData } from '@queues/psql/types'
import { runDataRetentionCleanup } from '@services/data-retention'
import { dataRetentionConfig } from '@services/data-retention/config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { getMinUuidv7ForDate } from '../../../modules/utils/ids.mts'
import processPsql from '../processors.mts'

describe('monthly data retention continuation dependencies', () => {
  it('defers reversal cases while membership operations continue and deletes unblocked cases on continuation', async () => {
    const expiredAt = new Date(Date.UTC(new Date().getUTCFullYear() - 8, 11, 31, 12))
    const { operationId, caseId } = await createCompletedFiscalLedgerOperation(
      'ineligible_purchase_reversal',
      expiredAt,
      'closed',
      expiredAt,
    )
    if (!caseId) throw new Error('Expected reversal case fixture')
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        batch_size: 2,
        max_batches_per_run: 1,
      }),
    )

    const initialJobId = `monthly-ledger-dep-${randomUUID()}`
    const runId = createHash('sha256').update(initialJobId).digest('hex')
    const continuationId = `data-retention-monthly__${runId}__1`
    onTestFinished(async () => {
      await (await psql.getJob(continuationId))?.remove()
    })

    const options = {
      retention: {
        families: ['paymentLedgers'] as const,
        paymentLedgers: {
          families: ['membership_operation', 'membership_reversal_case'] as const,
          recordIds: [operationId, caseId],
        },
      },
    }

    const first = (await processPsql(
      'dataRetentionCleanup',
      { cadence: 'monthly' },
      undefined,
      initialJobId,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(first.paymentLedgers).toEqual([
      { family: 'membership_operation', scanned: 1, deleted: 2, hasMore: true },
      { family: 'membership_reversal_case', scanned: 0, deleted: 0, hasMore: false },
    ])
    await expect(countFiscalLedgerChildren(operationId)).resolves.toEqual({
      receipts: 0,
      caseLinks: 0,
    })

    const continuation = await psql.getJob(continuationId)
    expect((continuation!.data as PsqlRetentionJobData).continuation?.monthlyRetention).toEqual({
      historyKinds: [],
      paymentLedgerFamilies: ['membership_operation', 'membership_reversal_case'],
    })

    const second = (await processPsql(
      'dataRetentionCleanup',
      continuation?.data as PsqlRetentionJobData,
      undefined,
      continuation!.id,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(second.paymentLedgers).toEqual([
      { family: 'membership_operation', scanned: 1, deleted: 1, hasMore: false },
      { family: 'membership_reversal_case', scanned: 1, deleted: 2, hasMore: false },
    ])
    await expect(paymentLedgerRecordExists('membership_operation', operationId)).resolves.toBe(
      false,
    )
    await expect(countReversalCaseRetentionRows(caseId)).resolves.toMatchObject({ cases: 0 })
  })

  it('defers lineage bindings while refund attributions continue and deletes unblocked bindings on continuation', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    onTestFinished(() => lock.release())
    const { base, ...range } = createHistoryRetentionWindow(10)
    const now = new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1))
    const cutoff = new Date(Date.UTC(base.getUTCFullYear() + 2, 0, 1))
    const seedBlockedBinding = async (offsetMs: number) => {
      const owner = await createTestUser()
      const appId = randomUUID()
      const sku = await createTestSku({ provider_application_id: appId })
      const membership = await createTestMembership({
        user_id: owner.id,
        sku_id: sku.id,
        provider_application_id: appId,
        provider_environment: 'test',
        stripe_subscription_id: `sub_${randomUUID()}`,
        binding_bound_at: new Date(base.getTime() - 1),
      })
      const bindingId = getMinUuidv7ForDate(new Date(base.getTime() + offsetMs))
      const recentId = getMinUuidv7ForDate(new Date(cutoff.getTime() + offsetMs))
      const changeId = getMinUuidv7ForDate(new Date(base.getTime() + offsetMs + 2))
      await seedReleasedLineageBindings(
        membership.membership_source_id,
        null,
        base,
        bindingId,
        recentId,
        cutoff,
      )
      await seedLineageBindingRefundAttribution(bindingId, membership.id, owner.id, changeId)
      return { bindingId, changeId }
    }
    const first = await seedBlockedBinding(1)
    const second = await seedBlockedBinding(4)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        batch_size: 1,
        max_batches_per_run: 1,
      }),
    )

    const initialJobId = `monthly-lineage-dep-${randomUUID()}`
    const runId = createHash('sha256').update(initialJobId).digest('hex')
    const continuationIds = [1, 2].map(step => `data-retention-monthly__${runId}__${step}`)
    onTestFinished(async () => {
      await Promise.all(continuationIds.map(async id => (await psql.getJob(id))?.remove()))
    })

    const options = {
      retention: {
        families: ['histories'] as const,
        histories: {
          kinds: ['membership_refund_attributions', 'membership_lineage_bindings'] as const,
          ...range,
          now,
        },
      },
    }

    const step0 = (await processPsql(
      'dataRetentionCleanup',
      { cadence: 'monthly' },
      undefined,
      initialJobId,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(step0.histories.membership_refund_attributions).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: true,
    })
    expect(step0.histories.membership_lineage_bindings).toEqual({
      scanned: 0,
      changed: 0,
      hasMore: false,
    })

    const cont1 = await psql.getJob(continuationIds[0]!)
    expect((cont1!.data as PsqlRetentionJobData).continuation?.monthlyRetention).toEqual({
      historyKinds: ['membership_refund_attributions', 'membership_lineage_bindings'],
      paymentLedgerFamilies: [],
    })
    expect(
      await readRemainingHistoryIds('membership_refund_attributions', [
        first.changeId,
        second.changeId,
      ]),
    ).toEqual([second.changeId])
    expect(await readRemainingLineageBindingIds([first.bindingId, second.bindingId])).toEqual([
      first.bindingId,
      second.bindingId,
    ])

    const step1 = (await processPsql(
      'dataRetentionCleanup',
      cont1?.data as PsqlRetentionJobData,
      undefined,
      cont1!.id,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(step1.histories.membership_refund_attributions).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: false,
    })
    expect(step1.histories.membership_lineage_bindings).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: true,
    })

    const cont2 = await psql.getJob(continuationIds[1]!)
    expect((cont2!.data as PsqlRetentionJobData).continuation?.monthlyRetention).toEqual({
      historyKinds: ['membership_lineage_bindings'],
      paymentLedgerFamilies: [],
    })

    const step2 = (await processPsql(
      'dataRetentionCleanup',
      cont2?.data as PsqlRetentionJobData,
      undefined,
      cont2!.id,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(step2.histories.membership_lineage_bindings).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: false,
    })
    expect(await readRemainingLineageBindingIds([first.bindingId, second.bindingId])).toEqual([])
  })
})
