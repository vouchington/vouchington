import { describe, expect, it, vi } from 'vitest'
import {
  beginTransaction,
  executeTestAdmittedPost,
  expireContributionAdmissionClaimForTest,
  getContributionAdmissionClaimForTest,
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  expireContributionAdmissionClaimDuringTransactionForTest,
} from '@voucha/test-helpers'
import { claimContributionAdmission } from './admission-reservations.mts'
import { renewContributionAdmissionLease } from './admission-lease-renewal.mts'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { runContributionAdmission } from './admission.mts'
import { renewContributionAdmissionLeaseFromWritePool } from './admission-lease-renewal-write-pool.mts'

describe('contribution admission lease renewal', () => {
  it('commits once when the keeper renews after the cooldown mutation snapshot', async () => {
    const restore = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    try {
      const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
      const input = {
        actorId: user.id,
        idempotencyKey: crypto.randomUUID(),
        intent: { post_type: 'discussion' },
      }
      const execute = vi.fn<typeof executeTestAdmittedPost>(async query => {
        const response = await executeTestAdmittedPost(query)
        const claim = await getContributionAdmissionClaimForTest(query, input)
        await expect(
          renewContributionAdmissionLeaseFromWritePool(claim.reservation_id, claim.lease_token),
        ).resolves.toBe(true)
        return response
      })
      const created = await runContributionAdmission({ ...input, execute })
      expect(created.kind).toBe('created')
      if (created.kind !== 'created') throw new Error('Expected a created post')
      await expect(runContributionAdmission({ ...input, execute })).resolves.toEqual({
        kind: 'replay',
        response: created.response,
      })
      expect(execute).toHaveBeenCalledOnce()
    } finally {
      restore()
    }
  })

  it('leaves an expired cooldown claim available for takeover', async () => {
    const restore = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    try {
      const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
      const input = {
        actorId: user.id,
        idempotencyKey: crypto.randomUUID(),
        intent: { post_type: 'discussion' },
        execute: executeTestAdmittedPost,
      }
      await expect(
        runContributionAdmission({
          ...input,
          beforeCommit: () => expireContributionAdmissionClaimForTest(input),
        }),
      ).resolves.toMatchObject({ kind: 'in_progress' })
      await expect(runContributionAdmission(input)).resolves.toMatchObject({ kind: 'created' })
    } finally {
      restore()
    }
  })

  it('renews the commit fence through the transaction-owned query', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const claim = await claimContributionAdmission(
      user.id,
      crypto.randomUUID(),
      { request: crypto.randomUUID() },
      {
        route: 'posts.create',
        scope: 'global',
        source: 'discussion',
        postType: 'discussion',
        policyRevision: 'test',
      },
    )
    expect(claim.kind).toBe('claimed')
    if (claim.kind !== 'claimed') return

    await using query = await beginTransaction()
    const renewedAt = await renewContributionAdmissionLease(
      query,
      claim.reservationId,
      claim.leaseToken,
    )
    await query.commit()
    expect(renewedAt).toBeInstanceOf(Date)
  })

  it('does not renew a lease that expires while its transaction stays open', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const claim = await claimContributionAdmission(
      user.id,
      crypto.randomUUID(),
      { request: crypto.randomUUID() },
      {
        route: 'posts.create',
        scope: 'global',
        source: 'discussion',
        postType: 'discussion',
        policyRevision: 'test',
      },
    )
    expect(claim.kind).toBe('claimed')
    if (claim.kind !== 'claimed') return

    await expect(
      renewExpiredContributionAdmissionLease(claim.reservationId, claim.leaseToken),
    ).resolves.toBeNull()
  })
})

async function renewExpiredContributionAdmissionLease(
  reservationId: string,
  leaseToken: string,
): Promise<Date | null> {
  await using query = await beginTransaction()
  await expireContributionAdmissionClaimDuringTransactionForTest(query, reservationId)
  const result = renewContributionAdmissionLease(query, reservationId, leaseToken)

  await query.commit()
  return await result
}
