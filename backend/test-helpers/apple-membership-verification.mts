import { randomUUID } from 'node:crypto'
import { createMembershipVerification } from '../services/memberships/verifications.mts'
import {
  createTestSku,
  createTestNativeMembershipProviderProduct,
  createTestLaunchedNativeMembershipPurchaseIntent,
} from './index.mts'

export async function createTestAppleVerificationFixture(
  userId: string,
  applicationId = `ai.voucha.apple-${randomUUID()}`,
  environment: 'test' | 'production' = 'test',
) {
  const sku = await createTestSku({ plan: 'plus' })
  const providerProductId = `ai.voucha.plus.${randomUUID()}`
  const providerProduct = await createTestNativeMembershipProviderProduct({
    membershipProductId: sku.id,
    provider: 'apple_app_store',
    environment,
    applicationId,
    providerProductId,
  })
  const purchaseIntentId = await createTestLaunchedNativeMembershipPurchaseIntent({
    userId,
    membershipProviderProductId: providerProduct.id,
  })
  return { applicationId, environment, providerProductId, purchaseIntentId }
}

export async function submitTestAppleVerification(
  userId: string,
  fixture: { purchaseIntentId: string; applicationId: string; environment: 'test' | 'production' },
  signedTransactionInfo: string,
) {
  return createMembershipVerification({
    userId,
    provider: 'apple_app_store',
    purchaseIntentId: fixture.purchaseIntentId,
    trustedProviderContext: {
      applicationId: fixture.applicationId,
      environment: fixture.environment,
    },
    idempotencyKey: randomUUID(),
    evidence: { signed_transaction_info: signedTransactionInfo },
  })
}
