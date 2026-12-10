import { randomInt } from 'node:crypto'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import { insertTestRefundSourceBoundaryChange } from '@voucha/test-helpers/entities/membership-source-rebinding'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { removeTerminalStripeWorkForRetention } from '@voucha/test-helpers/payment-ledger-retention'
import { createTestStripeDeletionEvent } from '@voucha/test-helpers/stripe-event-work'
import { describe, expect, it, onTestFinished } from 'vitest'
import { markStripeEventCompleted } from '../../stripe/event-lifecycle.mts'
import { markStripeEventProcessing } from '../../stripe/event-processing.mts'
import { insertStripeEvent } from '../../stripe/insert-event.mts'
import { runDataRetentionCleanup } from '../cleanup.mts'

describe('monthly membership Stripe replay retention', () => {
  it('keeps an expired membership replay key until its Stripe work has been processed and removed', async () => {
    const kind = 'membership_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const year = randomInt(3000, 9000)
    const boundary = new Date(Date.UTC(year, 0, 1))
    const old = new Date(boundary.getTime() - 1)
    const member = await createTestMembership({ user_id: (await createTestUser()).id })
    const event = await insertStripeEvent(createTestStripeDeletionEvent())
    const finish = async () => {
      await markStripeEventCompleted(event.id, 'processed', event.lease_token)
      await removeTerminalStripeWorkForRetention(event.id)
    }
    onTestFinished(finish)
    await markStripeEventProcessing(event.id, event.lease_token)
    const change = await insertTestRefundSourceBoundaryChange({
      userId: member.user_id,
      sourceId: member.membership_source_id,
      stripeEventId: event.stripe_event_id,
      at: old,
    })
    ids.push(change.targetId)
    const run = (now: Date) =>
      runDataRetentionCleanup(
        { batchSize: 1, maxBatches: 1 },
        {
          families: ['histories'],
          histories: { kinds: [kind], now, lowerBoundDate: old, upperBoundDate: boundary },
        },
      )

    expect((await run(new Date(Date.UTC(year + 7, 0, 1)))).histories[kind].changed).toBe(0)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([change.targetId])
    await finish()
    expect((await run(new Date(Date.UTC(year + 7, 1, 1)))).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([])
  })
})
