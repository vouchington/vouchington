import { randomUUID } from 'node:crypto'
import {
  InAppOwnershipType,
  type JWSTransactionDecodedPayload,
} from '@apple/app-store-server-library'
import { createMembershipVerification, getMembershipByUserId } from '@services/memberships'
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

describe('Apple notification reconciliation', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('keeps independently verified family notification evidence durable until recipients prove distinct receipts', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const fixture = await createFixture()
    const accepted = await ingestAppleAppStoreNotification({
      evidence: { signedPayload: fixture.signedPayload },
      environment: 'test',
      applicationId: fixture.applicationId,
      verifier: makeVerifier(fixture),
    })
    const historyCalls: string[] = []
    const dependencies = reconciliationDependencies(fixture, historyCalls)

    const notification = {
      evidenceId: accepted.evidenceId,
      providerLineageId: fixture.providerLineageId,
      environment: 'test',
    } as const
    await reconcileAppleNotification(notification, dependencies)
    await reconcileAppleNotification(notification, dependencies)
    expect(historyCalls).toEqual([fixture.providerLineageId])
    await expect(getMembershipByUserId(firstUser.id)).resolves.toBeNull()
    await expect(getMembershipByUserId(secondUser.id)).resolves.toBeNull()

    await proveFamilyReceipt(firstUser.id, fixture, `family-receipt-${randomUUID()}`)
    await proveFamilyReceipt(secondUser.id, fixture, `family-receipt-${randomUUID()}`)

    await expect(getMembershipByUserId(firstUser.id)).resolves.toMatchObject({ plan: 'plus' })
    await expect(getMembershipByUserId(secondUser.id)).resolves.toMatchObject({ plan: 'plus' })
  })
  it('isolates a recipient revocation and cannot regress it with stale family receipt evidence', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const fixture = await createFixture()
    const firstReceipt = `family-receipt-${randomUUID()}`
    const secondReceipt = `family-receipt-${randomUUID()}`
    await proveFamilyReceipt(firstUser.id, fixture, firstReceipt)
    await proveFamilyReceipt(secondUser.id, fixture, secondReceipt)
    const revokedReceipt = `family-revoked-receipt-${randomUUID()}`

    await proveFamilyReceipt(firstUser.id, fixture, revokedReceipt, {
      revocationDate: Date.parse('2026-09-05T00:00:00.000Z'),
    })
    await proveFamilyReceipt(firstUser.id, fixture, firstReceipt)

    await expect(getMembershipByUserId(firstUser.id)).resolves.toBeNull()
    await expect(getMembershipByUserId(secondUser.id)).resolves.toMatchObject({ plan: 'plus' })
  })
  it('binds and projects direct notification evidence for its launched purchase intent', async () => {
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
    const accepted = await ingestAppleAppStoreNotification({
      evidence: { signedPayload: fixture.signedPayload },
      environment: 'test',
      applicationId: fixture.applicationId,
      verifier,
    })
    await expect(
      reconcileAppleNotification(
        {
          evidenceId: accepted.evidenceId,
          providerLineageId: fixture.providerLineageId,
          environment: 'test',
        },
        reconciliationDependencies(fixture, [], verifier),
      ),
    ).resolves.toBeUndefined()

    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({ plan: 'plus' })
  })
  it('rejects provider-valid notification evidence that is still purchase-pending', async () => {
    const fixture = await createFixture()
    const accepted = await ingestAppleAppStoreNotification({
      evidence: { signedPayload: fixture.signedPayload },
      environment: 'test',
      applicationId: fixture.applicationId,
      verifier: makeVerifier(fixture),
    })
    const verifier = makeVerifier(fixture, fixture.latestTransaction, {
      purchaseDate: Date.now() + 86_400_000,
      expiresDate: Date.now() + 172_800_000,
    })

    await expect(
      reconcileAppleNotification(
        {
          evidenceId: accepted.evidenceId,
          providerLineageId: fixture.providerLineageId,
          environment: 'test',
        },
        reconciliationDependencies(fixture, [], verifier),
      ),
    ).resolves.toBeUndefined()
    await expect(
      getTestMembershipProviderEvidenceTerminalState(accepted.evidenceId),
    ).resolves.toMatchObject({
      rejected_at: expect.any(Date),
      rejection_reason: 'invalid_evidence',
      observation_count: 0,
    })
  })
  it('rejects direct notification evidence without its launched purchase intent', async () => {
    const fixture = await createFixture()
    const verifier = makeVerifier(fixture, fixture.latestTransaction, {
      appAccountToken: randomUUID(),
      inAppOwnershipType: InAppOwnershipType.PURCHASED,
    })
    const accepted = await ingestAppleAppStoreNotification({
      evidence: { signedPayload: fixture.signedPayload },
      environment: 'test',
      applicationId: fixture.applicationId,
      verifier,
    })

    await expect(
      reconcileAppleNotification(
        {
          evidenceId: accepted.evidenceId,
          providerLineageId: fixture.providerLineageId,
          environment: 'test',
        },
        reconciliationDependencies(fixture, [], verifier),
      ),
    ).resolves.toBeUndefined()
    await expect(
      getTestMembershipProviderEvidenceTerminalState(accepted.evidenceId),
    ).resolves.toMatchObject({
      rejected_at: expect.any(Date),
      rejection_reason: 'invalid_evidence',
      observation_count: 0,
    })
  })
})

async function proveFamilyReceipt(
  userId: string,
  fixture: Awaited<ReturnType<typeof createFixture>>,
  receiptTransactionId: string,
  transaction: Partial<JWSTransactionDecodedPayload> = {},
): Promise<void> {
  const verification = await createMembershipVerification({
    userId,
    provider: 'apple_app_store',
    purchaseIntentId: null,
    idempotencyKey: randomUUID(),
    evidence: { signed_transaction_info: receiptTransactionId },
  })
  await processAppleMembershipVerification(verification.id, {
    createVerifier: () => makeVerifier(fixture, receiptTransactionId, transaction),
  })
}
