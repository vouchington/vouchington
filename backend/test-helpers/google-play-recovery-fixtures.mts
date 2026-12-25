import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { write } from '@data-stores/psql'
import {
  createMembershipVerification,
  getMembershipByUserId,
  getMembershipSourceIdByMembershipId,
} from '../services/memberships/index.mts'
import type {
  GoogleOidcTrustMaterial,
  GooglePlaySubscriptionsV2Client,
} from '../services/memberships/google/index.mts'
import { loadVerification } from '../services/memberships/verification-read.mts'
import {
  createTestNativeMembershipProviderProduct,
  createTestSku,
  createTestUser,
} from './index.mts'
import { getTestGooglePlayAcknowledgementId } from './google-play-memberships.mts'
import { processWithGooglePlay } from './google-play-provider-stub.mts'

/** A verified Google Play membership with the durable rows its recovery sweeps read. */
export async function createTestGooglePlayRecoveryFixture(): Promise<{
  acknowledgementId: string
  sourceId: string
  applicationId: string
  productId: string
  purchaseToken: string
  client: GooglePlaySubscriptionsV2Client
  userId: string
}> {
  const user = await createTestUser()
  const applicationId = `ai.voucha.google-${randomUUID()}`
  const productId = `plus.monthly.${randomUUID()}`
  const purchaseToken = `google-token-${randomUUID()}`
  const sku = await createTestSku({ plan: 'plus' })
  await createTestNativeMembershipProviderProduct({
    membershipProductId: sku.id,
    provider: 'google_play',
    environment: 'test',
    applicationId,
    providerProductId: productId,
  })
  const verification = await createMembershipVerification({
    userId: user.id,
    provider: 'google_play',
    purchaseIntentId: null,
    idempotencyKey: randomUUID(),
    trustedProviderContext: { environment: 'test', applicationId },
    evidence: { purchase_token: purchaseToken },
  })
  const client = recoveryClient({ applicationId, productId, purchaseToken, userId: user.id })
  await processWithGooglePlay(verification.id, client)
  const membership = await getMembershipByUserId(user.id)
  if (!membership) throw new Error('Expected verified Google Play membership')
  const [sourceId, acknowledgementId] = await Promise.all([
    getMembershipSourceIdByMembershipId(membership.id),
    getTestGooglePlayAcknowledgementId(verification.id),
  ])
  if (!sourceId || !acknowledgementId) throw new Error('Expected durable Google Play recovery rows')
  return {
    sourceId,
    acknowledgementId,
    applicationId,
    productId,
    purchaseToken,
    client,
    userId: user.id,
  }
}

function recoveryClient(options: {
  applicationId: string
  productId: string
  purchaseToken: string
  userId: string
}): GooglePlaySubscriptionsV2Client {
  return {
    getSubscription: async ({ packageName, purchaseToken }) => {
      if (packageName !== options.applicationId || purchaseToken !== options.purchaseToken)
        throw new Error('Unexpected Google Play recovery request')
      return {
        latestOrderId: `synthetic-order-${randomUUID()}`,
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
        testPurchase: {},
        externalAccountIdentifiers: {
          obfuscatedExternalAccountId: createHash('sha256').update(options.userId).digest('hex'),
        },
        lineItems: [
          {
            productId: options.productId,
            expiryTime: new Date(Date.now() + 60 * 86_400_000).toISOString(),
          },
        ],
      }
    },
    acknowledgeSubscription: async () => undefined,
  }
}

export function makeSignedTestGoogleOidcTrust(): {
  authorization: string
  trust: GoogleOidcTrustMaterial
} {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const audience = `https://example.com/google-push/${randomUUID()}`
  const serviceAccountEmail = `push-${randomUUID()}@example.iam.gserviceaccount.com`
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'synthetic-key' })).toString(
    'base64url',
  )
  const claims = Buffer.from(
    JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: audience,
      email: serviceAccountEmail,
      email_verified: true,
      iat: now,
      exp: now + 300,
    }),
  ).toString('base64url')
  const input = `${header}.${claims}`
  return {
    authorization: `Bearer ${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`,
    trust: {
      issuer: 'https://accounts.google.com',
      audience,
      serviceAccountEmail,
      keysById: {
        'synthetic-key': publicKey.export({
          format: 'jwk',
        }) as GoogleOidcTrustMaterial['keysById'][string],
      },
    },
  }
}

export function makeTestGooglePlayRtdnPush(options: {
  applicationId: string
  purchaseToken: string
}): Buffer {
  const notification = {
    packageName: options.applicationId,
    eventTimeMillis: String(Date.now()),
    subscriptionNotification: {
      notificationType: 2,
      purchaseToken: options.purchaseToken,
      subscriptionId: `plus.monthly.${randomUUID()}`,
    },
  }
  return Buffer.from(
    JSON.stringify({
      message: {
        messageId: `synthetic-rtdn-${randomUUID()}`,
        data: Buffer.from(JSON.stringify(notification)).toString('base64'),
      },
    }),
  )
}

/** The verification a stored notification created, which is keyed by its evidence ID. */
export async function loadTestNotificationVerification(userId: string, evidenceId: string) {
  return loadVerification(write, userId, evidenceId)
}
