import { afterAll, describe, expect, it } from 'vitest'
import {
  actionIntent,
  decisionRationale,
  receiptHold,
  refundReceipt,
  restorationDeadline,
} from '@voucha/test-helpers/data-stores/psql/legal-record-guards'
import { createCopyrightNoticeSchemaFixture } from '@voucha/test-helpers/data-stores/psql/copyright-notice-schema'
import { insertGuestLifecycleCounterDeadline } from '@voucha/test-helpers/data-stores/psql/copyright-guest-lifecycle'
import { insertTestCopyrightDecisionRationaleForCase } from '@voucha/test-helpers/data-stores/psql/copyright-decision-rationale'
import {
  createTestAdministratorRefundOperation,
  insertTestDashboardRefundReceipt,
} from '@voucha/test-helpers/entities/membership-refund-reconciliation-schema'
import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import { seedCopyrightIntakeAuditReview } from '@voucha/test-helpers/copyright-operational-email-retention'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import {
  placeCopyrightEmailReceiptPreservationHold,
  releaseCopyrightEmailReceiptPreservationHold,
} from '../../../services/copyright-notices/retention-receipt-preservation.mts'
import { onGracefulShutdown } from '../index.mts'

describe('retained legal records', () => {
  afterAll(async () => {
    await onGracefulShutdown()
  })
  it('preserves refund facts and refuses early deletion', async () => {
    const { membershipSourceId } = await createTestAdministratorRefundOperation()
    await insertTestDashboardRefundReceipt(membershipSourceId)
    const receipt = refundReceipt(membershipSourceId)
    const before = await receipt.read()
    expect(before).toHaveLength(1)
    await expect(receipt.rewrite()).rejects.toMatchObject({
      code: 'P0001',
      message: 'membership refund receipt facts are immutable',
    })
    await expect(receipt.remove()).rejects.toMatchObject({
      code: 'P0001',
      message: 'membership refund receipts cannot be deleted',
    })
    expect(await receipt.read()).toEqual(before)
  })
  it('allows one release and retains the released email hold', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const intake = await createRetentionParsedEmail('single-release')
    await seedCopyrightIntakeAuditReview(intake.id)
    const { id } = await placeCopyrightEmailReceiptPreservationHold(
      reviewer,
      intake.id,
      'court_request',
    )
    const released = await releaseCopyrightEmailReceiptPreservationHold(reviewer, intake.id, id)
    const hold = receiptHold(id)
    const before = await hold.read()
    expect(before).toMatchObject([
      { released_at: released.released_at, released_by_id: reviewer.id },
    ])
    await expect(hold.releaseAgain()).rejects.toMatchObject({
      code: '23514',
      message: 'copyright email receipt preservation holds change only by a single release',
    })
    await expect(hold.remove()).rejects.toMatchObject({
      code: '23514',
      message:
        'copyright email receipt preservation holds are retained until the receipt review retires',
    })
    expect(await hold.read()).toEqual(before)
  })
  it('retains the original decision rationale', async () => {
    const { noticeId, actorUserId } = await createCopyrightNoticeSchemaFixture()
    const rationale = decisionRationale(
      await insertTestCopyrightDecisionRationaleForCase(noticeId, actorUserId),
    )
    const before = await rationale.read()
    expect(before).toHaveLength(1)
    const error = {
      code: '23514',
      message: 'copyright decision rationale is retained legal evidence',
    }
    await expect(rationale.rewrite()).rejects.toMatchObject(error)
    await expect(rationale.remove()).rejects.toMatchObject(error)
    expect(await rationale.read()).toEqual(before)
  })
  it('cannot reopen or retarget a completed action', async () => {
    const { actionIntentId } = await createCopyrightNoticeSchemaFixture()
    const other = await createCopyrightNoticeSchemaFixture()
    const intent = actionIntent(actionIntentId)
    await intent.complete()
    const before = await intent.read()
    expect(before).toMatchObject([{ state: 'completed' }])
    await expect(intent.reopen()).rejects.toMatchObject({
      code: '23514',
      message: 'terminal copyright action intent cannot change',
    })
    await expect(intent.retarget(other.restrictionId, other.noticeId)).rejects.toMatchObject({
      code: '23514',
      message: 'copyright action intent identity and revision fence are immutable',
    })
    expect(await intent.read()).toEqual(before)
  })
  it('cannot reschedule, reopen or delete a resolved restoration deadline', async () => {
    const { noticeId, actorUserId } = await createCopyrightNoticeSchemaFixture()
    const afterDays = (days: number) => new Date(Date.now() + days * 86400000)
    await insertGuestLifecycleCounterDeadline({
      noticeId,
      actorId: actorUserId,
      bodyCiphertext: 'test-counter-notice',
      receivedAt: afterDays(-20),
      earliestRestorationAt: afterDays(-6),
      escalationAt: afterDays(-2),
      restorationDeadlineAt: afterDays(-1),
    })
    const deadline = restorationDeadline(noticeId)
    await deadline.resolve()
    const before = await deadline.read()
    expect(before).toMatchObject([{ resolved_at: expect.any(Date) }])
    await expect(deadline.reschedule()).rejects.toMatchObject({
      code: '23514',
      message: 'copyright deadline origin and schedule are immutable',
    })
    await expect(deadline.reopen()).rejects.toMatchObject({
      code: '23514',
      message: 'copyright deadline terminal outcome is immutable',
    })
    await expect(deadline.remove()).rejects.toMatchObject({
      code: '23514',
      message: 'copyright deadlines are durable statutory records',
    })
    expect(await deadline.read()).toEqual(before)
  })
})
