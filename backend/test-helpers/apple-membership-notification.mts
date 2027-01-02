import { randomUUID } from 'node:crypto'
import {
  AppStoreServerAPIClient,
  AutoRenewStatus,
  Environment,
  InAppOwnershipType,
  Status,
  type JWSTransactionDecodedPayload,
} from '@apple/app-store-server-library'
import { vi } from 'vitest'
import type { AppleNotificationReconciliationVerifier } from '../services/memberships/apple/notification-verifier.mts'
import { createTestNativeMembershipProviderProduct, createTestSku } from './index.mts'

export async function createFixture() {
  const applicationId = `ai.voucha.apple-reconcile-${randomUUID()}`
  vi.stubEnv('APPLE_APP_STORE_APPLICATION_ID', applicationId)
  const sku = await createTestSku({ plan: 'plus' })
  const providerProductId = `ai.voucha.plus.${randomUUID()}`
  const providerProduct = await createTestNativeMembershipProviderProduct({
    membershipProductId: sku.id,
    provider: 'apple_app_store',
    environment: 'test',
    applicationId,
    providerProductId,
  })
  return {
    applicationId,
    membershipProviderProductId: providerProduct.id,
    latestTransaction: `latest-transaction-${randomUUID()}`,
    providerLineageId: `original-transaction-${randomUUID()}`,
    providerProductId,
    signedPayload: `signed-notification-${randomUUID()}`,
    submittedTransaction: `submitted-transaction-${randomUUID()}`,
  }
}

export function reconciliationDependencies(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  historyCalls: string[],
  verifier = makeVerifier(fixture),
  status: Status = Status.ACTIVE,
) {
  vi.stubEnv('APPLE_APP_STORE_SERVER_API_ISSUER_ID', 'synthetic-issuer')
  vi.stubEnv('APPLE_APP_STORE_SERVER_API_KEY_ID', 'synthetic-key')
  vi.stubEnv('APPLE_APP_STORE_SERVER_API_PRIVATE_KEY', 'synthetic-private-key')
  vi.spyOn(AppStoreServerAPIClient.prototype, 'getTransactionHistory').mockImplementation(
    async transactionId => {
      historyCalls.push(transactionId)
      return {
        signedTransactions: [fixture.submittedTransaction, fixture.latestTransaction],
        hasMore: false,
      }
    },
  )
  vi.spyOn(AppStoreServerAPIClient.prototype, 'getAllSubscriptionStatuses').mockResolvedValue({
    bundleId: fixture.applicationId,
    environment: Environment.SANDBOX,
    data: [
      {
        lastTransactions: [
          {
            status,
            originalTransactionId: fixture.providerLineageId,
            signedTransactionInfo: fixture.latestTransaction,
            signedRenewalInfo: 'latest-renewal',
          },
        ],
      },
    ],
  })
  return { createVerifier: () => verifier }
}

export function makeVerifier(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  receiptTransactionId = fixture.latestTransaction,
  transaction: Partial<JWSTransactionDecodedPayload> = {},
): AppleNotificationReconciliationVerifier {
  return {
    async verifyAndDecodeNotification() {
      return {
        notificationUUID: `notification-${fixture.providerLineageId}`,
        data: {
          bundleId: fixture.applicationId,
          environment: Environment.SANDBOX,
          signedTransactionInfo: fixture.submittedTransaction,
        },
      }
    },
    async verifyAndDecodeRenewalInfo() {
      return {
        autoRenewStatus: AutoRenewStatus.ON,
        environment: Environment.SANDBOX,
        originalTransactionId: fixture.providerLineageId,
        productId: fixture.providerProductId,
      }
    },
    async verifyAndDecodeTransaction(
      signedTransactionInfo: string,
    ): Promise<JWSTransactionDecodedPayload> {
      return {
        appAccountToken: undefined,
        bundleId: fixture.applicationId,
        environment: Environment.SANDBOX,
        expiresDate: Math.floor(performance.timeOrigin) + 30 * 86_400_000, // per-run, future
        inAppOwnershipType: InAppOwnershipType.FAMILY_SHARED,
        originalTransactionId: fixture.providerLineageId,
        productId: fixture.providerProductId,
        purchaseDate: Date.parse('2026-08-01T00:00:00.000Z'),
        signedDate: Date.parse('2026-09-01T00:00:00.000Z'),
        transactionId:
          signedTransactionInfo === fixture.submittedTransaction
            ? fixture.submittedTransaction
            : receiptTransactionId,
        ...transaction,
      }
    },
  }
}
