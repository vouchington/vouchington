import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  enqueueBulkReconcileMicrosoftStoreSources,
  enqueueProcessGooglePlayNotification,
} from '@queues/memberships/enqueues'
import { memberships } from '@queues/memberships/queues'
import { getMembershipByUserId } from '@services/memberships'
import { ingestGooglePlayRtdnPush } from '@services/memberships/google'
import { processMembershipVerification } from '@services/memberships/process-verification'
import {
  createTestAppleRecoveryJob,
  createTestAppleRecoveryNotification,
} from '@voucha/test-helpers/apple-recovery-fixtures'
import { withGooglePlay } from '@voucha/test-helpers/google-play-provider-stub'
import { getTestPendingGooglePlayVerification } from '@voucha/test-helpers/google-play-recovery'
import {
  createTestGooglePlayRecoveryFixture,
  loadTestNotificationVerification,
  makeSignedTestGoogleOidcTrust,
  makeTestGooglePlayRtdnPush,
} from '@voucha/test-helpers/google-play-recovery-fixtures'
import {
  getTestMicrosoftStoreRecoveryCursor,
  getTestPendingMicrosoftStoreVerification,
  setTestMicrosoftStoreRecoveryCursor,
} from '@voucha/test-helpers/microsoft-store-memberships'
import { createActiveMicrosoftStoreFixture } from '@voucha/test-helpers/microsoft-store-source-fixture'
import { stubMicrosoftStoreProvider } from '@voucha/test-helpers/microsoft-store-provider-stub'
import { getEnqueuedJobId } from '@voucha/test-helpers/queue-jobs'
import { enableStoreBillingForTest } from '@voucha/test-helpers/store-billing'
import { uuidBefore } from '@voucha/test-helpers/uuid-before'
import { recoverAppleNotifications } from './apple-notification-recovery.mts'
import {
  processGooglePlayActiveSource,
  processGooglePlayNotification,
  recoverGooglePlayAcknowledgements,
  recoverGooglePlayActiveSources,
  recoverGooglePlayNotifications,
} from './google-play.mts'
import { processMicrosoftStoreSource, recoverMicrosoftStoreSources } from './microsoft-store.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

describe('store billing switches off, with real PostgreSQL and GlideMQ', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('dispatches no Google notification recovery until the switch is on', async () => {
    const { evidenceId } = await ingestNotification({
      applicationId: `ai.voucha.google-${randomUUID()}`,
      purchaseToken: `google-token-${randomUUID()}`,
    })
    await expect(
      sweptWhileOffThenOn(
        `google-play-notification__${evidenceId}`,
        recoverGooglePlayNotifications,
      ),
    ).resolves.toEqual({ off: false, on: true })
  })

  it('recovers Google active sources while the switch is off, only with a service account', async () => {
    const { sourceId } = await createVerifiedGooglePlayFixture()
    const bucket = Math.floor(Date.now() / (60 * 60 * 1000))
    const jobId = `google-play-active-source__${sourceId}__${bucket}`

    await expect(swept(jobId, recoverGooglePlayActiveSources)).resolves.toBe(true)
    vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY', '')
    await expect(swept(jobId, recoverGooglePlayActiveSources)).resolves.toBe(false)
  })

  it('removes access for a Google Play expiry found by source recovery while the switch is off', async () => {
    const fixture = await createVerifiedGooglePlayFixture()
    await expect(getMembershipByUserId(fixture.userId)).resolves.not.toBeNull()

    await processGooglePlayActiveSource({ sourceId: fixture.sourceId })
    const recoveryId = await getTestPendingGooglePlayVerification(fixture)
    if (!recoveryId) throw new Error('Expected source recovery to create a verification')
    await removeJobs(recoveryId)
    await withGooglePlay(
      {
        ...fixture.client,
        getSubscription: async options => ({
          ...(await fixture.client.getSubscription(options)),
          subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED',
          lineItems: [
            {
              productId: fixture.productId,
              expiryTime: new Date(Date.now() - 60_000).toISOString(),
            },
          ],
        }),
      },
      () => processMembershipVerification(recoveryId),
    )

    await expect(getMembershipByUserId(fixture.userId)).resolves.toBeNull()
  })

  it('recovers Google acknowledgements while the switch is off, only with a service account', async () => {
    const { acknowledgementId } = await createVerifiedGooglePlayFixture()
    const jobId = `google-play-acknowledgement__${acknowledgementId}`

    await expect(swept(jobId, recoverGooglePlayAcknowledgements)).resolves.toBe(true)
    vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL', '')
    await expect(swept(jobId, recoverGooglePlayAcknowledgements)).resolves.toBe(false)
  })

  it('dispatches no Apple notification recovery until the switch is on', async () => {
    const { evidenceId, jobId } = await createTestAppleRecoveryNotification()
    const sweep = async () =>
      recoverAppleNotifications(await createTestAppleRecoveryJob(), {
        evidenceIds: [evidenceId],
        batchSize: 1,
      })
    await expect(sweptWhileOffThenOn(jobId, sweep)).resolves.toEqual({ off: false, on: true })
  })

  it('recovers Microsoft Store sources while the switch is off, only with credentials', async () => {
    const { sourceId, verificationId } = await createActiveMicrosoftStoreFixture()
    const [enqueued] = await enqueueBulkReconcileMicrosoftStoreSources([{ sourceId }])
    const jobId = getEnqueuedJobId(enqueued)
    await removeJobs(jobId, verificationId)
    const savedCursor = await getTestMicrosoftStoreRecoveryCursor()
    onTestFinished(() =>
      setTestMicrosoftStoreRecoveryCursor(savedCursor ?? { cursor: null, upperBound: null }),
    )
    const sweep = async () => {
      await setTestMicrosoftStoreRecoveryCursor({
        cursor: uuidBefore(sourceId),
        upperBound: sourceId,
      })
      await recoverMicrosoftStoreSources()
    }

    await expect(swept(jobId, sweep)).resolves.toBe(true)
    vi.stubEnv('MICROSOFT_STORE_CLIENT_SECRET', '')
    await expect(swept(jobId, sweep)).resolves.toBe(false)
  })

  it('removes access for a Microsoft Store revocation found while the switch is off', async () => {
    const fixture = await createActiveMicrosoftStoreFixture()
    await removeJobs(fixture.verificationId)
    await processMicrosoftStoreSource({ sourceId: fixture.sourceId })
    const recoveryId = await getTestPendingMicrosoftStoreVerification(fixture)
    if (!recoveryId) throw new Error('Expected source recovery to create a verification')
    await removeJobs(recoveryId)
    stubMicrosoftStoreProvider({
      ...fixture.client,
      queryCollections: async options => {
        const items = await fixture.client.queryCollections(options)
        return items.map(item => ({ ...item, status: 'Revoked' as const }))
      },
    })

    await processMembershipVerification(recoveryId)

    await expect(getMembershipByUserId(fixture.userId)).resolves.toBeNull()
  })

  it('applies a Google Play refund notification while the switch is off', async () => {
    const fixture = await createVerifiedGooglePlayFixture()
    await expect(getMembershipByUserId(fixture.userId)).resolves.not.toBeNull()
    const { evidenceId } = await ingestNotification(fixture)

    await processGooglePlayNotification({ evidenceId })
    const verification = await loadTestNotificationVerification(fixture.userId, evidenceId)
    if (!verification) throw new Error('Expected the notification to create a verification')
    await removeJobs(verification.id)
    await withGooglePlay(
      {
        ...fixture.client,
        getSubscription: async options => {
          const subscription = await fixture.client.getSubscription(options)
          return {
            ...subscription,
            subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED',
            lineItems: [
              {
                productId: fixture.productId,
                expiryTime: new Date(Date.now() - 60_000).toISOString(),
              },
            ],
          }
        },
      },
      () => processMembershipVerification(verification.id),
    )

    await expect(getMembershipByUserId(fixture.userId)).resolves.toBeNull()
  })
})

/** The row is durable and its job is missing, so only the switch decides whether a sweep sends it. */
async function sweptWhileOffThenOn(jobId: string, sweep: () => Promise<unknown>) {
  onTestFinished(() => removeJobs(jobId))
  await removeJobs(jobId)
  await sweep()
  const off = (await memberships.getJob(jobId)) !== null

  onTestFinished(await enableStoreBillingForTest())
  await sweep()
  return { off, on: (await memberships.getJob(jobId)) !== null }
}

/** The row is durable and its job is missing, so only the sweep can send it. */
async function swept(jobId: string, sweep: () => Promise<unknown>) {
  onTestFinished(() => removeJobs(jobId))
  await removeJobs(jobId)
  await sweep()
  return (await memberships.getJob(jobId)) !== null
}

async function createVerifiedGooglePlayFixture() {
  const restore = await enableStoreBillingForTest()
  try {
    const fixture = await createTestGooglePlayRecoveryFixture()
    await removeJobs(`google-play-acknowledgement__${fixture.acknowledgementId}`)
    return fixture
  } finally {
    restore()
  }
}

async function ingestNotification(options: { applicationId: string; purchaseToken: string }) {
  const { authorization, trust } = makeSignedTestGoogleOidcTrust()
  const accepted = await ingestGooglePlayRtdnPush({
    rawBody: makeTestGooglePlayRtdnPush(options),
    authorization,
    environment: 'test',
    applicationId: options.applicationId,
    trust,
    enqueue: async data => {
      await enqueueProcessGooglePlayNotification(data)
    },
  })
  await removeJobs(`google-play-notification__${accepted.evidenceId}`)
  return accepted
}

async function removeJobs(...jobIds: string[]) {
  await Promise.all(jobIds.map(async jobId => (await memberships.getJob(jobId))?.remove()))
}
