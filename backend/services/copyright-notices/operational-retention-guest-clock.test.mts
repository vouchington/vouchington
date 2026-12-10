import { describe, expect, it, onTestFinished } from 'vitest'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import {
  positionCopyrightOperationalCursor,
  readCopyrightOperationalRow,
} from '@voucha/test-helpers/copyright-operational-retention'
import { seedUnusedCopyrightGuestCapability } from '@voucha/test-helpers/copyright-operational-guest-capabilities'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { revokeCopyrightGuestCapability } from './guest-capabilities.mts'
import { sweepCopyrightOperationalRetention } from './operational-retention.mts'

const DAY_MS = 24 * 60 * 60 * 1_000
const future = (days: number) => new Date(Date.now() + days * DAY_MS)

describe('copyright guest capability retention clock', () => {
  useCopyrightOperationalCursorReservation()

  it('defers a capability being revoked and retires it on the next pass', async () => {
    const notice = await createRetentionMinimalCase()
    const now = new Date()
    const capabilityId = await seedUnusedCopyrightGuestCapability(
      notice.noticeId,
      new Date(now.getTime() - 91 * DAY_MS),
    )
    await positionCopyrightOperationalCursor('guest_capabilities', capabilityId)
    const options = {
      now: future(91),
      retentionDays: 90,
      batchSize: 10,
      maxBatches: 1,
      recordIds: [capabilityId],
    }
    let concurrentSweep: Awaited<ReturnType<typeof sweepCopyrightOperationalRetention>> | undefined
    const restore = runBeforePostgresStatementForTest(
      '/* revokeCopyrightGuestCapability:event */',
      async () => {
        concurrentSweep = await sweepCopyrightOperationalRetention('guest_capabilities', options)
      },
    )
    onTestFinished(restore)

    await revokeCopyrightGuestCapability({
      currentUser: notice.moderator,
      noticeId: notice.noticeId,
      capabilityId,
      revokedAt: now,
    })
    expect(concurrentSweep).toEqual({ scanned: 1, deleted: 0, hasMore: false })
    expect(await readCopyrightOperationalRow('guest_capabilities', capabilityId)).toBe(true)
    await expect(
      sweepCopyrightOperationalRetention('guest_capabilities', options),
    ).resolves.toEqual({ scanned: 1, deleted: 1, hasMore: false })
    expect(await readCopyrightOperationalRow('guest_capabilities', capabilityId)).toBe(false)
  })
})
