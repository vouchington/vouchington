import {
  failCopyrightWriteWithUnrelatedConflict,
  readClaimantCopyrightNoticeIds,
} from '@voucha/test-helpers/data-stores/psql/copyright-write-conflicts'
import { createTestPostgresLockWaiter } from '@voucha/test-helpers/postgres-lock-waiter'
import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import {
  concealJurisdictionPolicyApprovals,
  insertJurisdictionPolicyApproval,
  insertJurisdictionPolicyWithdrawal,
  readCopyrightTerritorialContractShape,
  withRolledBackTerritorialTransaction,
} from '@voucha/test-helpers/data-stores/psql/copyright-eu-uk-contracts'
import {
  acknowledgeUkCopyrightNotice,
  recordUkCopyrightAcknowledgmentFailure,
} from './uk-acknowledgment.mts'
import { receiveUkCopyrightNotice } from './uk-notice-receipt.mts'
import { receiveTerritorialCopyrightNoticeInTransaction } from './territorial-notice-receipt.mts'
import { recordUkCopyrightRedressDecision, submitUkCopyrightRedress } from './uk-redress.mts'
import { recordUkCopyrightReview } from './uk-review.mts'
import { recordCopyrightJurisdictionPolicyApproval } from './jurisdiction-policy.mts'
import type { TerritorialNoticeRequest } from './territorial-fields.mts'

function noticeRequest(): TerritorialNoticeRequest {
  const suffix = crypto.randomUUID()
  return {
    contact: `claimant-${suffix}@example.test`,
    contentDescription: `Work ${suffix}`,
    grounds: `Grounds ${suffix}`,
    hostedUseUrl: `https://example.test/${suffix}`,
  }
}

describe('UK copyright notice contracts', () => {
  it('records one approval when administrators submit the same policy version concurrently', async () => {
    const administrator = await createTestUser({ administrator: true })
    const policyVersion = `uk-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
    const input = { jurisdiction: 'uk' as const, policyVersion }
    const results = await Promise.allSettled([
      recordCopyrightJurisdictionPolicyApproval(administrator, input),
      recordCopyrightJurisdictionPolicyApproval(administrator, input),
    ])
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'fulfilled',
          value: expect.objectContaining({ jurisdiction: 'uk', policy_version: policyVersion }),
        }),
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ status: 409 }),
        }),
      ]),
    )
  })

  it('fails closed without an approved policy and after that approval is withdrawn', async () => {
    const claimant = await createTestUser()
    await withRolledBackTerritorialTransaction(async transaction => {
      await concealJurisdictionPolicyApprovals(transaction, 'uk', claimant.id)
      await expect(
        receiveTerritorialCopyrightNoticeInTransaction(
          { user: claimant, identity: `user:${claimant.id}` },
          'uk',
          crypto.randomUUID(),
          noticeRequest(),
          transaction,
        ),
      ).rejects.toMatchObject({ status: 403, message: 'UK copyright notices are not available' })
      const approvalId = await insertJurisdictionPolicyApproval(
        transaction,
        'uk',
        `uk-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
        claimant.id,
      )
      const requester = { user: claimant, identity: `user:${claimant.id}` }
      const key = crypto.randomUUID()
      const request = noticeRequest()
      const opened = await receiveTerritorialCopyrightNoticeInTransaction(
        requester,
        'uk',
        key,
        request,
        transaction,
      )
      expect(opened.route_destination).toBe('staff_queue')
      await insertJurisdictionPolicyWithdrawal(transaction, approvalId, claimant.id)
      await expect(
        receiveTerritorialCopyrightNoticeInTransaction(requester, 'uk', key, request, transaction),
      ).resolves.toEqual({ ...opened, is_duplicate: true })
      await expect(
        receiveTerritorialCopyrightNoticeInTransaction(
          { user: claimant, identity: `user:${claimant.id}` },
          'uk',
          crypto.randomUUID(),
          noticeRequest(),
          transaction,
        ),
      ).rejects.toMatchObject({ status: 403, message: 'UK copyright notices are not available' })
    })
  })

  it('propagates an unrelated unique violation and rolls back the territorial receipt', async () => {
    const [claimant, administrator] = await Promise.all([
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    await recordCopyrightJurisdictionPolicyApproval(administrator, {
      jurisdiction: 'uk',
      policyVersion: `uk-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
    })
    const key = crypto.randomUUID()
    const restore = failCopyrightWriteWithUnrelatedConflict(
      '/* receiveTerritorialCopyrightNotice:receipt */',
      key,
      claimant.id,
    )
    try {
      await expect(
        receiveUkCopyrightNotice(
          { user: claimant, identity: `user:${claimant.id}` },
          key,
          noticeRequest(),
        ),
      ).rejects.toMatchObject({ code: '23505', constraint: 'retained_user_identities_pkey' })
    } finally {
      restore()
    }
    await expect(readClaimantCopyrightNoticeIds(claimant.id)).resolves.toEqual([])
  })

  it('records receipt, human review, and redress without EU rows or a US clock', async () => {
    const [claimant, staff, administrator, stranger] = await Promise.all([
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    await recordCopyrightJurisdictionPolicyApproval(administrator, {
      jurisdiction: 'uk',
      policyVersion: `uk-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
    })
    const key = crypto.randomUUID()
    const request = noticeRequest()
    const requester = { user: claimant, identity: `user:${claimant.id}` }
    await using holder = await beginTransaction()
    const first = await receiveTerritorialCopyrightNoticeInTransaction(
      requester,
      'uk',
      key,
      request,
      holder,
    )
    await using waiter = await createTestPostgresLockWaiter({
      holder,
      lock: { kind: 'transaction' },
      selected: {
        marker: '/* receiveTerritorialCopyrightNotice:receipt */',
        binding: { index: 5, value: key },
      },
    })
    const second = receiveTerritorialCopyrightNoticeInTransaction(
      requester,
      'uk',
      key,
      request,
      waiter.query,
    )
    await waiter.waitForLock(second)
    await holder.commit()
    const receipt = await second
    await waiter.query.commit()
    expect(first.is_duplicate).toBe(false)
    expect(receipt).toEqual({ ...first, is_duplicate: true })
    const acknowledgment = await acknowledgeUkCopyrightNotice(claimant, receipt.notice_id)
    expect(receipt.route_destination).toBe('staff_queue')
    expect(acknowledgment.acknowledged_at).toBeInstanceOf(Date)
    expect(acknowledgment.escalated).toBe(false)
    await expect(
      recordUkCopyrightReview(stranger, receipt.notice_id, {
        text: 'Not staff',
        publicExplanation: 'No action taken.',
        outcome: 'no_action',
        targets: [],
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      submitUkCopyrightRedress(claimant, receipt.notice_id, crypto.randomUUID(), 'Too soon'),
    ).rejects.toMatchObject({ status: 404 })
    const review = await recordUkCopyrightReview(staff, receipt.notice_id, {
      text: 'Staff review rationale',
      publicExplanation: 'No action taken.',
      outcome: 'no_action',
      targets: [],
    })
    expect(review.automation_disclosure).toBe('human')
    const redress = await submitUkCopyrightRedress(
      claimant,
      receipt.notice_id,
      crypto.randomUUID(),
      'Please review this notice',
    )
    const decision = await recordUkCopyrightRedressDecision(staff, receipt.notice_id, redress.id, {
      disposition: 'maintain',
      rationale: 'Staff kept the recorded review',
    })
    expect(decision.staff_disposition).toBe('maintain')
    const failing = await receiveUkCopyrightNotice(
      { user: claimant, identity: `user:${claimant.id}` },
      crypto.randomUUID(),
      noticeRequest(),
    )
    await recordUkCopyrightAcknowledgmentFailure(staff, failing.notice_id)
    await recordUkCopyrightAcknowledgmentFailure(staff, failing.notice_id)
    await recordUkCopyrightAcknowledgmentFailure(staff, failing.notice_id)
    await recordUkCopyrightAcknowledgmentFailure(staff, failing.notice_id)
    const exhausted = await recordUkCopyrightAcknowledgmentFailure(staff, failing.notice_id)
    expect(exhausted.escalated).toBe(true)
    await expect(readCopyrightTerritorialContractShape(receipt.notice_id)).resolves.toMatchObject({
      jurisdiction: 'uk',
      accepted_at: null,
      provisional_withholding_at: null,
      deadline_count: 0,
      target_count: 0,
      lifecycle_event_count: 0,
      eu_receipt_count: 0,
      eu_statement_count: 0,
      uk_receipt_count: 1,
      uk_review_count: 1,
    })
  })
})
