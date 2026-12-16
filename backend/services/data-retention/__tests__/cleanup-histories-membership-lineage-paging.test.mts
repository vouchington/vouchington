import { randomUUID } from 'node:crypto'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import {
  acquireHistoryRetentionSweepTestLock,
  snapshotHistoryCursorForTest,
  restoreHistoryCursorForTest,
} from '@voucha/test-helpers/history-retention-reads'
import { createHistoryRetentionWindow } from '@voucha/test-helpers/history-retention-seeds'
import {
  readRemainingLineageBindingIds,
  seedReleasedLineageBindings,
} from '@voucha/test-helpers/membership-lineage-retention'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { interceptPostgresTransactionsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { v7 as uuidv7 } from 'uuid'
import { describe, expect, it, vi } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'

const kind = 'membership_lineage_bindings'

describe('membership lineage binding retention', () => {
  it('commits independent and refund history before a ledger failure and defers lineage', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    const config = 'dynamic_configuration_revisions'
    const refund = 'membership_refund_attributions'
    const priorConfig = await snapshotHistoryCursorForTest(config)
    const priorRefund = await snapshotHistoryCursorForTest(refund)
    const priorBinding = await snapshotHistoryCursorForTest(kind)
    try {
      await restoreHistoryCursorForTest(config, null)
      await restoreHistoryCursorForTest(refund, null)
      await restoreHistoryCursorForTest(kind, null)
      const { base, ...range } = createHistoryRetentionWindow(10)
      await expect(
        runDataRetentionCleanup(
          { batchSize: 1, maxBatches: 1 },
          {
            families: ['histories', 'paymentLedgers'],
            histories: {
              kinds: [config, refund, kind],
              ...range,
              persistentCursorForTest: true,
              now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
            },
            paymentLedgers: { maxBatches: 0 },
          },
        ),
      ).rejects.toThrow('Payment ledger retention requires positive limits')
      expect(await snapshotHistoryCursorForTest(config)).toMatchObject({ is_sweep_complete: true })
      expect(await snapshotHistoryCursorForTest(refund)).toMatchObject({ is_sweep_complete: true })
      expect(await snapshotHistoryCursorForTest(kind)).toBeNull()
    } finally {
      await restoreHistoryCursorForTest(config, priorConfig)
      await restoreHistoryCursorForTest(refund, priorRefund)
      await restoreHistoryCursorForTest(kind, priorBinding)
      await lock.release()
    }
  })

  it('retires an eligible binding after ledger cleanup even when daily login token cleanup fails', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    try {
      const { base, ...range } = createHistoryRetentionWindow(10)
      const owner = await createTestUser()
      const membership = await createTestMembership({
        user_id: owner.id,
        stripe_subscription_id: `sub_${randomUUID()}`,
      })
      const expired = uuidv7({ msecs: base.getTime() })
      const recent = uuidv7({ msecs: base.getTime() + 1 })
      await seedReleasedLineageBindings(
        membership.membership_source_id,
        null,
        base,
        expired,
        recent,
        new Date(Date.UTC(base.getUTCFullYear() + 1, 0, 1)),
      )
      const failure = new Error('login token cleanup failed')
      const recordPhase = vi.fn<(phase: string) => void>()
      const restore = interceptPostgresTransactionsForTest(transaction =>
        rejectQuery(
          transaction,
          statement => {
            if (statement.includes('selectExpiredStripeEventLedgerPage')) recordPhase('ledger')
            if (statement.includes('listRawMembershipLineageBindingCandidates'))
              recordPhase('bindings')
            if (!statement.includes('deleteAuthSessionRetentionTokenPage')) return false
            recordPhase('auth')
            return true
          },
          failure,
        ),
      )
      try {
        await expect(
          runDataRetentionCleanup(
            { batchSize: 1, maxBatches: 1 },
            {
              cadence: 'daily',
              families: ['histories', 'paymentLedgers', 'emailAddressLoginTokens'],
              paymentLedgers: { recordIds: [] },
              histories: {
                kinds: [kind],
                ...range,
                now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
              },
            },
          ),
        ).rejects.toBe(failure)
      } finally {
        restore()
      }
      expect(recordPhase.mock.calls.map(([phase]) => phase)).toEqual(['ledger', 'bindings', 'auth'])
      expect(await readRemainingLineageBindingIds([expired, recent])).toEqual([recent])
    } finally {
      await lock.release()
    }
  })

  it('resumes after a deleted release even when the next binding has a smaller id', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    const prior = await snapshotHistoryCursorForTest(kind)
    try {
      await restoreHistoryCursorForTest(kind, null)
      const { base, ...range } = createHistoryRetentionWindow(10)
      const owner = await createTestUser()
      const membership = await createTestMembership({
        user_id: owner.id,
        stripe_subscription_id: `sub_${randomUUID()}`,
      })
      const first = uuidv7({ msecs: base.getTime() + 1 })
      const tied = uuidv7({ msecs: base.getTime() + 2 })
      const last = uuidv7({ msecs: base.getTime() })
      await seedReleasedLineageBindings(
        membership.membership_source_id,
        null,
        base,
        first,
        last,
        new Date(base.getTime() + 1),
        tied,
      )
      const sweep = async () =>
        (
          await runDataRetentionCleanup(
            { batchSize: 1, maxBatches: 1 },
            {
              families: ['histories'],
              histories: {
                kinds: [kind],
                ...range,
                persistentCursorForTest: true,
                now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
              },
            },
          )
        ).histories[kind]
      expect(await sweep()).toEqual({ scanned: 1, changed: 1, hasMore: true })
      expect(await readRemainingLineageBindingIds([first, tied, last])).toEqual([last, tied])
      expect(await snapshotHistoryCursorForTest(kind)).toMatchObject({
        cursor_id: first,
        cursor_released_at: expect.stringMatching(/001[+-]/),
      })
      expect(await sweep()).toEqual({ scanned: 1, changed: 1, hasMore: true })
      expect(await readRemainingLineageBindingIds([tied, last])).toEqual([last])
      expect(await sweep()).toEqual({ scanned: 1, changed: 1, hasMore: false })
      expect(await snapshotHistoryCursorForTest(kind)).toMatchObject({
        cursor_id: null,
        cursor_released_at: null,
      })
    } finally {
      await restoreHistoryCursorForTest(kind, prior)
      await lock.release()
    }
  })
})
