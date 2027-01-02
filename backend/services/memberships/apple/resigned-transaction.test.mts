import { randomUUID } from 'node:crypto'
import { InAppOwnershipType, Status } from '@apple/app-store-server-library'
import {
  createMembershipVerification,
  getMembershipByUserId,
  getMembershipVerification,
} from '@services/memberships'
import {
  createTestLaunchedNativeMembershipPurchaseIntent,
  createTestUser,
  getTestMembershipProviderEvidenceTerminalState,
} from '@voucha/test-helpers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ingestAppleAppStoreNotification } from './notification-ingress.mts'
import { processAppleMembershipVerification } from './process-verification.mts'
import { reconcileAppleNotification } from './reconcile-notification.mts'
import {
  createFixture,
  makeVerifier,
  reconciliationDependencies,
} from '@voucha/test-helpers/apple-membership-notification'
import { submitTestAppleVerification } from '@voucha/test-helpers/apple-membership-verification'

describe('Verified direct Apple transaction revisions', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('finalizes re-signed evidence without granting twice or letting stale evidence undo revocation', async () => {
    const user = await createTestUser()
    const fixture = await createFixture()
    const purchaseIntentId = await createTestLaunchedNativeMembershipPurchaseIntent({
      userId: user.id,
      membershipProviderProductId: fixture.membershipProviderProductId,
    })
    const identity = {
      inAppOwnershipType: InAppOwnershipType.PURCHASED,
      transactionId: randomUUID(),
      appAccountToken: purchaseIntentId,
    }
    const verify = async (signedDate: number, revocationDate?: number) => {
      const verification = await submitTestAppleVerification(
        user.id,
        { purchaseIntentId },
        randomUUID(),
      )
      await processAppleMembershipVerification(verification.id, {
        createVerifier: () =>
          makeVerifier(fixture, identity.transactionId, {
            ...identity,
            signedDate,
            revocationDate,
          }),
      })
      await expect(getMembershipVerification(user.id, verification.id)).resolves.toMatchObject({
        status: 'verified',
      })
    }

    const now = Date.now()
    await verify(now - 4000)
    const initial = await getMembershipByUserId(user.id)
    expect(initial?.plan).toBe('plus')
    await verify(now - 4000)
    await verify(now - 3000)
    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({ id: initial?.id })
    await verify(now - 1000, now - 2000)
    await expect(getMembershipByUserId(user.id)).resolves.toBeNull()
    await verify(now - 2500)
    await expect(getMembershipByUserId(user.id)).resolves.toBeNull()
    const renewal = await submitTestAppleVerification(user.id, { purchaseIntentId }, randomUUID())
    await processAppleMembershipVerification(renewal.id, {
      createVerifier: () =>
        makeVerifier(fixture, identity.transactionId, {
          ...identity,
          transactionId: randomUUID(),
          purchaseDate: now - 900,
          signedDate: now - 800,
        }),
    })
    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({ plan: 'plus' })
    await verify(now - 500, now - 2000)
    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({ plan: 'plus' })
  })
  it.each([Status.BILLING_GRACE_PERIOD, Status.BILLING_RETRY])(
    'retains authoritative status %s over a later inferred expiry, but honors a signed revocation',
    async status => {
      const user = await createTestUser()
      const fixture = await createFixture()
      const purchaseIntentId = await createTestLaunchedNativeMembershipPurchaseIntent({
        userId: user.id,
        membershipProviderProductId: fixture.membershipProviderProductId,
      })
      const now = Date.now()
      const transaction = {
        appAccountToken: purchaseIntentId,
        inAppOwnershipType: InAppOwnershipType.PURCHASED,
        purchaseDate: now - 60000,
        expiresDate: now - 5000,
        signedDate: now - 4000,
      }
      const verifier = makeVerifier(fixture, fixture.latestTransaction, transaction)
      const { evidenceId } = await ingestAppleAppStoreNotification({
        evidence: { signedPayload: fixture.signedPayload },
        environment: 'test',
        applicationId: fixture.applicationId,
        verifier,
      })
      await reconcileAppleNotification(
        { evidenceId, providerLineageId: fixture.providerLineageId, environment: 'test' },
        reconciliationDependencies(fixture, [], verifier, status),
      )
      const current = await getMembershipByUserId(user.id)
      expect(current?.plan).toBe('plus')
      const verify = async (signedDate: number, revocationDate?: number) => {
        const receipt = await submitTestAppleVerification(
          user.id,
          { purchaseIntentId },
          randomUUID(),
        )
        await processAppleMembershipVerification(receipt.id, {
          createVerifier: () =>
            makeVerifier(fixture, fixture.latestTransaction, {
              ...transaction,
              signedDate,
              revocationDate,
            }),
        })
        await expect(getMembershipVerification(user.id, receipt.id)).resolves.toMatchObject({
          status: 'verified',
        })
      }
      await verify(now - 3000)
      await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({ id: current?.id })
      await verify(now - 1000, now - 2000)
      await expect(getMembershipByUserId(user.id)).resolves.toBeNull()
    },
  )

  it.each([Status.ACTIVE, Status.REVOKED])(
    'reconciles concurrent direct receipt and notification status %s for the same transaction',
    async status => {
      const user = await createTestUser()
      const fixture = await createFixture()
      const purchaseIntentId = await createTestLaunchedNativeMembershipPurchaseIntent({
        userId: user.id,
        membershipProviderProductId: fixture.membershipProviderProductId,
      })
      const verifier = makeVerifier(fixture, fixture.latestTransaction, {
        appAccountToken: purchaseIntentId,
        inAppOwnershipType: InAppOwnershipType.PURCHASED,
      })
      const { evidenceId } = await ingestAppleAppStoreNotification({
        evidence: { signedPayload: fixture.signedPayload },
        environment: 'test',
        applicationId: fixture.applicationId,
        verifier,
      })
      const receipt = await createMembershipVerification({
        userId: user.id,
        provider: 'apple_app_store',
        purchaseIntentId,
        idempotencyKey: randomUUID(),
        evidence: { signed_transaction_info: randomUUID() },
      })
      const dependencies = reconciliationDependencies(fixture, [], verifier, status)
      await Promise.all([
        processAppleMembershipVerification(receipt.id, dependencies),
        reconcileAppleNotification(
          { evidenceId, providerLineageId: fixture.providerLineageId, environment: 'test' },
          dependencies,
        ),
      ])
      await expect(getMembershipVerification(user.id, receipt.id)).resolves.toMatchObject({
        status: 'verified',
      })
      await expect(
        getTestMembershipProviderEvidenceTerminalState(evidenceId),
      ).resolves.toMatchObject({
        verified_at: expect.any(Date),
        rejected_at: null,
      })
      const current = await getMembershipByUserId(user.id)
      expect(current?.plan ?? null).toBe(status === Status.REVOKED ? null : 'plus')
    },
  )
})
