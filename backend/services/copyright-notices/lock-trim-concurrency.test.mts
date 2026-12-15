import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import { readOwnedPolicyWithdrawals } from '@voucha/test-helpers/copyright-policy-withdrawal-contention'
import { appendTestCopyrightNoticeSubmission } from '@voucha/test-helpers/copyright-notice-submissions'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'
import {
  acceptCounterNoticeForRestoration,
  createCopyrightRestorationHoldFixture,
  deliverInitialCopyrightWithhold,
} from '@voucha/test-helpers/copyright-restoration-hold-fixtures'
import { readClaimantCopyrightNoticeIds } from '@voucha/test-helpers/data-stores/psql/copyright-write-conflicts'
import {
  afterPostgresTransactionQueryForTest,
  beforePostgresTransactionQueryForTest,
} from '@voucha/test-helpers/injected-postgres-transactions'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { createTestPostgresLockWaiter } from '@voucha/test-helpers/postgres-lock-waiter'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { createSignedInCopyrightForm } from '@voucha/test-helpers/services/copyright-notices/screened-form'
import { appendCopyrightSubmissionAssessment } from './compliance.mts'
import { admitCopyrightEmailCorrespondence } from './email-correspondence-admission.mts'
import { rejectCopyrightEmailCorrespondence } from './email-correspondence-rejection.mts'
import { appendCopyrightLegalHoldAssessment, createCopyrightCounterNotice } from './index.mts'
import {
  recordCopyrightJurisdictionPolicyApproval,
  withdrawCopyrightJurisdictionPolicyApproval,
} from './jurisdiction-policy.mts'
import { createEligibleCopyrightRestoreIntent } from './restoration.mts'
import { acceptCopyrightNoticeAndImposeRestriction } from './restrictions.mts'
import type { TerritorialNoticeRequest } from './territorial-fields.mts'
import { receiveTerritorialCopyrightNoticeInTransaction } from './territorial-notice-receipt.mts'
import { receiveUkCopyrightNotice } from './uk-notice-receipt.mts'

function noticeRequest(): TerritorialNoticeRequest {
  const suffix = randomUUID()
  return {
    contact: `claimant-${suffix}@example.test`,
    contentDescription: `Work ${suffix}`,
    grounds: `Grounds ${suffix}`,
    hostedUseUrl: `https://example.test/${suffix}`,
  }
}

describe('copyright lock-trim concurrency invariants', () => {
  useCopyrightIntakeEnvironment()

  beforeEach(() => {
    installTestMediaDeliveryEdge()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('rejects a conflicting territorial idempotency-key retry with 409 and leaves one notice', async () => {
    const [administrator, claimant] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    await recordCopyrightJurisdictionPolicyApproval(administrator, {
      jurisdiction: 'uk',
      policyVersion: `uk-${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    })
    const key = randomUUID()
    const requester = { user: claimant, identity: `user:${claimant.id}` }
    await using holder = await beginTransaction()
    const first = await receiveTerritorialCopyrightNoticeInTransaction(
      requester,
      'uk',
      key,
      noticeRequest(),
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
      noticeRequest(),
      waiter.query,
    )
    await waiter.waitForLock(second)
    await holder.commit()
    await expect(second).rejects.toMatchObject({ status: 409 })
    await waiter.query.rollback()
    await expect(readClaimantCopyrightNoticeIds(claimant.id)).resolves.toEqual([first.notice_id])
  })

  it('rejects territorial notice creation when approval is withdrawn before the notice insert', async () => {
    const [administrator, claimant] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const approval = await recordCopyrightJurisdictionPolicyApproval(administrator, {
      jurisdiction: 'uk',
      policyVersion: `uk-${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    })
    onTestFinished(async () => {
      if ((await readOwnedPolicyWithdrawals(approval.id)).length === 0)
        await withdrawCopyrightJurisdictionPolicyApproval(administrator, approval.id)
    })
    const request = noticeRequest()
    const restore = beforePostgresTransactionQueryForTest(
      '/* receiveTerritorialCopyrightNotice:notice */',
      values => values.includes(request.contentDescription),
      async () => {
        await withdrawCopyrightJurisdictionPolicyApproval(administrator, approval.id)
      },
    )
    onTestFinished(restore)

    await expect(
      receiveUkCopyrightNotice(
        { user: claimant, identity: `user:${claimant.id}` },
        randomUUID(),
        request,
      ),
    ).rejects.toMatchObject({ status: 403 })
    await expect(readClaimantCopyrightNoticeIds(claimant.id)).resolves.toEqual([])
  })

  it('rejects a racing submission assessment on the tip guard and leaves one assessment', async () => {
    const [moderator, form] = await Promise.all([
      createTestUser({ extraRoles: ['moderator'] }),
      createSignedInCopyrightForm(),
    ])
    const submissionId = form.intake.copyright_notice_submission_id
    const noticeId = form.intake.copyright_notice_id
    const caseLocked = Promise.withResolvers<number>()
    const releaseFirst = Promise.withResolvers<void>()
    let held = false
    const restore = afterPostgresTransactionQueryForTest(
      '/* lockCopyrightCaseForSubmission */',
      values => values.includes(submissionId),
      async query => {
        if (held) return
        held = true
        caseLocked.resolve(await getTestPostgresBackendProcessId(query))
        await releaseFirst.promise
      },
    )
    onTestFinished(restore)

    const first = appendCopyrightSubmissionAssessment({
      submissionId,
      assessedAt: new Date(),
      currentUser: moderator,
      substantiallyCompliant: true,
    })
    void first.catch(caseLocked.reject)
    try {
      const holderProcessId = await caseLocked.promise
      const secondOutcome = await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: '/* lockCopyrightCaseForSubmission */',
          releaseHolder: async () => releaseFirst.resolve(),
        },
        async waitForLock => {
          const second = appendCopyrightSubmissionAssessment({
            submissionId,
            assessedAt: new Date(),
            currentUser: moderator,
            substantiallyCompliant: true,
          })
          await waitForLock(second)
          releaseFirst.resolve()
          return Promise.allSettled([second])
        },
      )
      expect(secondOutcome[0]?.status).toBe('rejected')
      if (secondOutcome[0]?.status === 'rejected') {
        expect(secondOutcome[0].reason).toMatchObject({
          status: 409,
          message: 'Assessment must extend the current assessment tip',
        })
      }
      await expect(first).resolves.toMatchObject({ copyright_notice_submission_id: submissionId })
    } finally {
      releaseFirst.resolve()
      await Promise.allSettled([first])
      restore()
    }
    const aggregate = await getCopyrightNoticePrivateAggregate(noticeId)
    expect(aggregate?.assessments).toHaveLength(1)
  })

  it('rejects email correspondence rejection with 409 after concurrent admission commits', async () => {
    const [moderator, notice] = await Promise.all([
      createTestUser({ extraRoles: ['moderator'] }),
      createRetentionMinimalCase(),
    ])
    const intake = await createRetentionParsedEmail(`corr-race-${randomUUID()}`, { reply: true })
    await linkCopyrightEmailIntakeToNotice({
      intakeId: intake.id,
      noticeId: notice.noticeId,
      linkKind: 'thread',
    })
    const noticeLocked = Promise.withResolvers<number>()
    const releaseAdmission = Promise.withResolvers<void>()
    const restore = afterPostgresTransactionQueryForTest(
      '/* admitCopyrightEmailCorrespondence:lockNotice */',
      values => values.includes(notice.noticeId),
      async query => {
        noticeLocked.resolve(await getTestPostgresBackendProcessId(query))
        await releaseAdmission.promise
      },
    )
    onTestFinished(restore)

    const admission = admitCopyrightEmailCorrespondence({
      currentUser: moderator,
      intakeId: intake.id,
      kind: 'supplement',
      targetIds: [],
      structuredSubmission: { summary: 'Supplemental information for the case.' },
      rationale: 'Relevant supplement.',
      recommendationId: null,
      manualFallbackReason: 'Agent output is unavailable.',
    })
    void admission.catch(noticeLocked.reject)
    try {
      const holderProcessId = await noticeLocked.promise
      const [rejectionOutcome] = await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: '/* lockCopyrightCaseForWrite */',
          releaseHolder: async () => releaseAdmission.resolve(),
        },
        async waitForLock => {
          const rejection = rejectCopyrightEmailCorrespondence({
            currentUser: moderator,
            intakeId: intake.id,
            kind: 'supplement',
            rationale: 'Rejecting concurrently.',
            recommendationId: null,
            manualFallbackReason: 'Agent output is unavailable.',
          })
          await waitForLock(rejection)
          releaseAdmission.resolve()
          return Promise.allSettled([rejection])
        },
      )
      await expect(admission).resolves.toMatchObject({
        noticeId: notice.noticeId,
        isDuplicate: false,
      })
      expect(rejectionOutcome?.status).toBe('rejected')
      if (rejectionOutcome?.status === 'rejected') {
        expect(rejectionOutcome.reason).toMatchObject({ status: 409 })
      }
    } finally {
      releaseAdmission.resolve()
      await Promise.allSettled([admission])
      restore()
    }
  })

  it('rejects restoration with 409 when a qualifying hold commits while waiting on the case lock', async () => {
    const fixture = await createCopyrightRestorationHoldFixture()
    const target = fixture.aggregate.targets[0]!
    const restriction = await acceptCopyrightNoticeAndImposeRestriction({
      noticeId: fixture.notice.id,
      targetId: target.id,
      assessmentId: fixture.assessment.id,
      imposedAt: new Date('2026-07-01T12:00:00.000Z'),
      imposedById: fixture.moderator.id,
    })
    await deliverInitialCopyrightWithhold(fixture.notice.id)
    const counterNotice = await createCopyrightCounterNotice(
      fixture.claimant,
      fixture.notice.id,
      randomUUID(),
      {
        name: 'Poster',
        address: '1 Main Street',
        telephone: '555-0100',
        consentToFederalJurisdiction: true,
        consentToServiceOfProcess: true,
        goodFaithMisidentificationUnderPenaltyOfPerjury: true,
        electronicSignature: 'Poster',
        targetIds: [target.id],
      },
    )
    const { deadline } = await acceptCounterNoticeForRestoration({
      noticeId: fixture.notice.id,
      submissionId: counterNotice.submission.id,
      moderator: fixture.moderator,
    })
    const now = new Date(deadline.earliest_restoration_at.getTime() + 60_000)
    const filing = await appendTestCopyrightNoticeSubmission({
      noticeId: fixture.notice.id,
      kind: 'court_or_ccb_hold',
      receivedAt: new Date(now.getTime() - 10_000),
      sourceKind: 'email',
      submittedByUserId: null,
      bodyCiphertext: `hold-${randomUUID()}`,
    })

    const noticeLocked = Promise.withResolvers<number>()
    const releaseHold = Promise.withResolvers<void>()
    let held = false
    const restore = afterPostgresTransactionQueryForTest(
      '/* lockCopyrightNoticeForLegalWrite */',
      values => values.includes(fixture.notice.id),
      async query => {
        if (held) return
        held = true
        noticeLocked.resolve(await getTestPostgresBackendProcessId(query))
        await releaseHold.promise
      },
    )
    onTestFinished(restore)

    const holdAssessment = appendCopyrightLegalHoldAssessment({
      currentUser: fixture.moderator,
      submissionId: filing.id,
      assessedAt: now,
      fromOriginalClaimant: true,
      proceedingKind: 'federal_court',
      ccbClaimKind: null,
      commencedAt: new Date(now.getTime() - 120_000),
      receivedByDesignatedAgentAt: new Date(now.getTime() - 10_000),
      sameMaterial: true,
      targetIds: [target.id],
      rationale: 'Qualifying court filing committed before restore intent creation.',
    })
    void holdAssessment.catch(noticeLocked.reject)
    try {
      const holderProcessId = await noticeLocked.promise
      const [restoreOutcome] = await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: '/* lockCopyrightNoticeForLegalWrite */',
          releaseHolder: async () => releaseHold.resolve(),
        },
        async waitForLock => {
          const restoreIntent = createEligibleCopyrightRestoreIntent({
            noticeId: fixture.notice.id,
            targetId: target.id,
            restrictionId: restriction.id,
            deadlineId: deadline.id,
            expectedPlacementRevision: target.placement_revision,
            now,
          })
          await waitForLock(restoreIntent)
          releaseHold.resolve()
          return Promise.allSettled([restoreIntent])
        },
      )
      await expect(holdAssessment).resolves.toMatchObject({ target_ids: [target.id] })
      expect(restoreOutcome?.status).toBe('rejected')
      if (restoreOutcome?.status === 'rejected') {
        expect(restoreOutcome.reason).toMatchObject({
          status: 409,
          message: 'Copyright restoration is not eligible',
        })
      }
    } finally {
      releaseHold.resolve()
      await Promise.allSettled([holdAssessment])
      restore()
    }
  })
})
