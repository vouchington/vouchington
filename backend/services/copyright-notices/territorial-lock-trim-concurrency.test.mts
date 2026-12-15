import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import { readOwnedPolicyWithdrawals } from '@voucha/test-helpers/copyright-policy-withdrawal-contention'
import { readClaimantCopyrightNoticeIds } from '@voucha/test-helpers/data-stores/psql/copyright-write-conflicts'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { createTestPostgresLockWaiter } from '@voucha/test-helpers/postgres-lock-waiter'
import {
  recordCopyrightJurisdictionPolicyApproval,
  withdrawCopyrightJurisdictionPolicyApproval,
} from './jurisdiction-policy.mts'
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

describe('territorial copyright lock-trim concurrency invariants', () => {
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
    const secondOutcome = Promise.allSettled([second])
    await waiter.waitForLock(second)
    await holder.commit()
    await expect(secondOutcome).resolves.toMatchObject([
      {
        status: 'rejected',
        reason: { status: 409 },
      },
    ])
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

  it('rejects territorial notice creation and rolls back the provisional notice when approval is withdrawn before the receipt insert', async () => {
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
    const key = randomUUID()
    const restore = beforePostgresTransactionQueryForTest(
      '/* receiveTerritorialCopyrightNotice:receipt */',
      values => values.includes(key),
      async () => {
        await withdrawCopyrightJurisdictionPolicyApproval(administrator, approval.id)
      },
    )
    onTestFinished(restore)

    await expect(
      receiveUkCopyrightNotice(
        { user: claimant, identity: `user:${claimant.id}` },
        key,
        noticeRequest(),
      ),
    ).rejects.toMatchObject({ status: 403 })
    await expect(readClaimantCopyrightNoticeIds(claimant.id)).resolves.toEqual([])
  })
})
