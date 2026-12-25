import { randomUUID } from 'node:crypto'
import {
  Environment,
  InAppOwnershipType,
  type JWSTransactionDecodedPayload,
} from '@apple/app-store-server-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getMembershipByUserId, getMembershipVerification } from '@services/memberships'
import { processMembershipVerification } from '@services/memberships/process-verification'
import {
  bindTestMembershipProviderLineageAccount,
  createTestMembershipProviderLineage,
  createTestUser,
  getTestMembershipProviderLineageAccountId,
} from '@voucha/test-helpers'
import {
  createTestAppleVerificationFixture,
  submitTestAppleVerification,
} from '@voucha/test-helpers/apple-membership-verification'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { getPendingAppleVerification } from './process-verification-context.mts'
import { createAppleVerificationLineage } from './process-verification-finalize.mts'
import { verifyAppleSignedTransactionEvidence } from './verify-transaction.mts'
import { MembershipProviderUnavailableError } from '../provider-unavailable.mts'
import { processAppleMembershipVerification } from './process-verification.mts'
import type { AppleTransactionVerifier } from './types.mts'
import { useStoreBilling } from '@voucha/test-helpers/store-billing'

describe('Apple verification finalization', () => {
  useStoreBilling()
  afterEach(() => vi.unstubAllEnvs())

  it('keeps a verification pending through a configuration outage and verifies it once restored', async () => {
    const user = await createTestUser()
    const fixture = await createTestAppleVerificationFixture(
      user.id,
      `ai.voucha.apple-production-${randomUUID()}`,
      'production',
    )
    const verification = await submitTestAppleVerification(
      user.id,
      fixture,
      `signed-config-recovery-${randomUUID()}`,
    )
    vi.stubEnv('APPLE_APP_STORE_APP_ID', undefined)

    await expect(processMembershipVerification(verification.id)).rejects.toBeInstanceOf(
      MembershipProviderUnavailableError,
    )
    await expect(getMembershipVerification(user.id, verification.id)).resolves.toMatchObject({
      status: 'pending',
      reason_code: null,
    })

    vi.stubEnv('APPLE_APP_STORE_APP_ID', '123456789')
    await processAppleMembershipVerification(verification.id, {
      createVerifier: () => makeProductionVerifier(fixture),
    })

    await expect(getMembershipVerification(user.id, verification.id)).resolves.toMatchObject({
      status: 'verified',
      reason_code: 'verified',
    })
  })

  it.each(['same', 'different'] as const)(
    'handles a notification binding the %s account between the lineage read and update',
    async account => {
      const user = await createTestUser()
      const fixture = await createTestAppleVerificationFixture(user.id, undefined, 'production')
      const sourceIdentity = {
        provider: 'apple_app_store' as const,
        environment: 'production' as const,
        applicationId: fixture.applicationId,
        providerLineageId: randomUUID(),
      }
      const lineageId = await createTestMembershipProviderLineage(sourceIdentity)
      const signed = `signed-${randomUUID()}`
      const verification = await submitTestAppleVerification(user.id, fixture, signed)
      const result = await verifyAppleSignedTransactionEvidence({
        evidence: { signed_transaction_info: signed },
        expected: {
          applicationId: fixture.applicationId,
          environment: 'production',
          expectedProduct: {
            membershipProductId: randomUUID(),
            providerProductId: fixture.providerProductId,
          },
          purchaseIntentId: fixture.purchaseIntentId,
        },
        verifier: makeProductionVerifier(fixture, sourceIdentity.providerLineageId),
      })
      if (!result.accepted) throw new Error(result.reasonCode)

      const winner = account === 'same' ? fixture.purchaseIntentId : randomUUID()
      let bound = false
      const attempt = withPostgresTransactionForTest(
        async query => {
          const context = await getPendingAppleVerification(verification.id, query)
          if (!context) throw new Error('Expected a pending Apple verification')
          return createAppleVerificationLineage(context, result.observation, query)
        },
        {
          marker: 'getAppleVerificationLineage',
          async complete() {
            if (bound) return
            await bindTestMembershipProviderLineageAccount(lineageId, winner)
            bound = true
          },
        },
      )
      const [outcome] = await Promise.allSettled([attempt])
      expect(outcome).toMatchObject(
        account === 'different'
          ? {
              status: 'rejected',
              reason: { name: 'AppleVerificationConflictError', reasonCode: 'wrong_account' },
            }
          : { status: 'fulfilled', value: lineageId },
      )
      await expect(getTestMembershipProviderLineageAccountId(sourceIdentity)).resolves.toBe(winner)
    },
  )

  it.each(['same', 'different'] as const)(
    'preserves the winning token if a %s account binds the notification-first lineage',
    async account => {
      const user = await createTestUser()
      const fixture = await createTestAppleVerificationFixture(user.id, undefined, 'production')
      const winnerUser = account === 'same' ? user : await createTestUser()
      const winnerFixture =
        account === 'same'
          ? fixture
          : await createTestAppleVerificationFixture(
              winnerUser.id,
              fixture.applicationId,
              'production',
            )
      const providerLineageId = `notification-first-race-${randomUUID()}`
      const sourceIdentity = {
        provider: 'apple_app_store' as const,
        environment: 'production' as const,
        applicationId: fixture.applicationId,
        providerLineageId,
      }
      await createTestMembershipProviderLineage(sourceIdentity)
      const verification = await submitTestAppleVerification(
        user.id,
        fixture,
        `signed-${randomUUID()}`,
      )
      const winner = await submitTestAppleVerification(
        winnerUser.id,
        winnerFixture,
        `signed-${randomUUID()}`,
      )

      const contenderReady = Promise.withResolvers<void>()
      const winnerFinished = Promise.withResolvers<void>()
      const contenderVerifier = makeProductionVerifier(fixture, providerLineageId)
      const contender = processAppleMembershipVerification(verification.id, {
        createVerifier: () => ({
          async verifyAndDecodeTransaction(signedTransactionInfo) {
            contenderReady.resolve()
            await winnerFinished.promise
            return contenderVerifier.verifyAndDecodeTransaction(signedTransactionInfo)
          },
        }),
      })
      try {
        await Promise.race([contenderReady.promise, contender])
        await processAppleMembershipVerification(winner.id, {
          createVerifier: () => makeProductionVerifier(winnerFixture, providerLineageId),
        })
      } finally {
        winnerFinished.resolve()
        await contender
      }

      await expect(getTestMembershipProviderLineageAccountId(sourceIdentity)).resolves.toBe(
        winnerFixture.purchaseIntentId,
      )
      await expect(getMembershipVerification(winnerUser.id, winner.id)).resolves.toMatchObject({
        status: 'verified',
      })
      await expect(getMembershipVerification(user.id, verification.id)).resolves.toMatchObject(
        account === 'same'
          ? { status: 'verified', reason_code: 'verified' }
          : { status: 'conflict', reason_code: 'wrong_account' },
      )
      await expect(getMembershipByUserId(winnerUser.id)).resolves.toMatchObject({ plan: 'plus' })
      const contenderMembership = await getMembershipByUserId(user.id)
      expect(contenderMembership?.plan ?? null).toBe(account === 'same' ? 'plus' : null)
    },
  )
})

function makeProductionVerifier(
  fixture: { applicationId: string; providerProductId: string; purchaseIntentId: string },
  providerLineageId = `original-transaction-${randomUUID()}`,
): AppleTransactionVerifier {
  return {
    async verifyAndDecodeTransaction(): Promise<JWSTransactionDecodedPayload> {
      return {
        appAccountToken: fixture.purchaseIntentId,
        originalTransactionId: providerLineageId,
        transactionId: `transaction-${randomUUID()}`,
        bundleId: fixture.applicationId,
        productId: fixture.providerProductId,
        purchaseDate: Date.parse('2026-08-01T00:00:00.000Z'),
        expiresDate: Math.floor(performance.timeOrigin) + 30 * 86_400_000,
        signedDate: Date.parse('2026-09-01T00:00:00.000Z'),
        environment: Environment.PRODUCTION,
        inAppOwnershipType: InAppOwnershipType.PURCHASED,
      }
    },
  }
}
