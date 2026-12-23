import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestUrlDirect } from '@voucha/test-helpers'
import {
  createTestReconciliationClock,
  insertTestReconciliationUrlClocks,
  touchTestReconciliationUrl,
} from '@voucha/test-helpers/entities/reconciliation-revisions'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { streamEntityReconciliationCandidateBatches } from '@services/entity-listener-reconciliation'
import { reconcileEntityBatches } from './reconciliation-batches.mts'

describe('reconciliation connections', () => {
  it('holds no connection per entity and reads each once while processed rows move', async () => {
    const user = await createTestUser()
    const url = (await insertTestUrlDirect(user.id, `https://conn-${user.id}.example.com/base`))!
    const msecs = createTestReconciliationClock()
    const clocks = await insertTestReconciliationUrlClocks(url.hostname.id, user.id, msecs)
    const ids = clocks.map(row => row.id)

    await withTrackedPostgresCheckouts(async checkouts => {
      const held: number[] = []
      const reconciled: string[] = []
      const batches = streamEntityReconciliationCandidateBatches(
        { start: new Date(msecs), end: new Date(msecs + 1) },
        { limits: { batchSize: 1, maxRows: 100 } },
      )
      await reconcileEntityBatches(
        batches,
        async candidate => {
          if (!ids.includes(candidate.entityId)) return
          held.push(checkouts.held())
          reconciled.push(candidate.entityId)
          // Takes the row out of the fixed window before the next page is read.
          await touchTestReconciliationUrl(candidate.entityId)
        },
        { hasMore: () => false, onMore: async () => {}, enqueueReportingDays: async () => {} },
      )
      expect(held).toEqual([0, 0, 0])
      expect(reconciled).toEqual(ids)
      expect(checkouts.total()).toBeGreaterThan(0)
    })
  })
})
