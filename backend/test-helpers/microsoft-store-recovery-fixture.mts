import {
  createMembershipVerification,
  getMembershipByUserId,
  getMembershipSourceIdByMembershipId,
} from '../services/memberships/index.mts'
import { MicrosoftStoreResponseError } from '../services/memberships/microsoft/response-error.mts'
import { processWithMicrosoftStore } from './microsoft-store-provider-stub.mts'
import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import type { MicrosoftStoreClient } from '../services/memberships/microsoft/types.mts'
import {
  createTestNativeMembershipProviderProduct,
  createTestSku,
  createTestUser,
} from '@voucha/test-helpers'
import { createTestMicrosoftStoreIdKey } from '@voucha/test-helpers/microsoft-store-id-key'

export async function createFixture(
  options: { mappingSkuId?: string | null; authoritativeSkuId?: string } = {},
) {
  const user = await createTestUser()
  const applicationId = `voucha.microsoft.${randomUUID()}`
  const productId = `9TEST${randomUUID().replaceAll('-', '').slice(0, 12)}`
  const mappingSkuId = options.mappingSkuId === undefined ? '0001' : options.mappingSkuId
  const authoritativeSkuId = options.authoritativeSkuId ?? mappingSkuId ?? '0001'
  const clientId = `microsoft-client-${randomUUID()}`
  vi.stubEnv('MICROSOFT_STORE_CLIENT_ID', clientId)
  const sku = await createTestSku({ plan: 'plus' })
  await createTestNativeMembershipProviderProduct({
    membershipProductId: sku.id,
    provider: 'microsoft_store',
    environment: 'test',
    applicationId,
    providerProductId: productId,
    skuId: mappingSkuId ?? undefined,
  })
  const recurrenceId = `recurrence-${randomUUID()}`
  const expiresAt = new Date(Date.now() + 30 * 86_400_000)
  return {
    user,
    clientId,
    applicationId,
    productId,
    authoritativeSkuId,
    recurrenceId,
    expiresAt,
    evidence: {
      collections_store_id_key: createTestMicrosoftStoreIdKey({
        kind: 'collections',
        clientId,
        userId: user.id,
      }),
      purchase_store_id_key: createTestMicrosoftStoreIdKey({
        kind: 'purchase',
        clientId,
        userId: user.id,
      }),
      publisher_user_id: user.id,
      product_id: productId,
      sku_id: mappingSkuId,
    },
    activeClient: activeClient({ productId, skuId: authoritativeSkuId, recurrenceId, expiresAt }),
  }
}

export function activeClient(options: {
  productId: string
  skuId: string
  recurrenceId: string
  expiresAt: Date
  revoked?: boolean
  modifiedAt?: Date
}): MicrosoftStoreClient {
  const modifiedAt = (options.modifiedAt ?? new Date()).toISOString()
  return {
    queryCollections: async () => [
      {
        id: `collection-${randomUUID()}`,
        recurrenceData: options.recurrenceId,
        modifiedDate: modifiedAt,
        productId: options.productId,
        skuId: options.skuId,
        endDate: options.revoked
          ? new Date(Date.now() - 1000).toISOString()
          : options.expiresAt.toISOString(),
        status: options.revoked ? 'Revoked' : 'Active',
      },
    ],
    queryRecurrences: async () => [
      {
        id: options.recurrenceId,
        productId: options.productId,
        skuId: options.skuId,
        startTime: new Date(Date.now() - 86_400_000).toISOString(),
        expirationTime: options.expiresAt.toISOString(),
        lastModified: modifiedAt,
        recurrenceState: 'Active',
        autoRenew: true,
      },
    ],
  }
}

export async function projectSource(fixture: Awaited<ReturnType<typeof createFixture>>) {
  const initial = await createMembershipVerification({
    userId: fixture.user.id,
    provider: 'microsoft_store',
    purchaseIntentId: null,
    idempotencyKey: randomUUID(),
    trustedProviderContext: { environment: 'test', applicationId: fixture.applicationId },
    evidence: fixture.evidence,
  })
  await processWithMicrosoftStore(initial.id, fixture.activeClient)
  const membership = await getMembershipByUserId(fixture.user.id)
  const sourceId = membership && (await getMembershipSourceIdByMembershipId(membership.id))
  if (!sourceId) throw new Error('Microsoft Store source was not projected')
  return sourceId
}

export function unavailableClient(): MicrosoftStoreClient {
  return {
    queryCollections: vi
      .fn<MicrosoftStoreClient['queryCollections']>()
      .mockRejectedValue(new MicrosoftStoreResponseError(503, false)),
    queryRecurrences: vi
      .fn<MicrosoftStoreClient['queryRecurrences']>()
      .mockRejectedValue(new MicrosoftStoreResponseError(503, false)),
  }
}
