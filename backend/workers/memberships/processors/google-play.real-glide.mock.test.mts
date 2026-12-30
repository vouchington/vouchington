import { pagedDispatchConfig } from '@data-stores/valkey-glide-mq/paged-dispatcher-config'
import { createTestAppleRecoveryJob } from '@voucha/test-helpers/apple-recovery-fixtures'
import { membershipWorkConfig } from '@services/memberships/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setGoogleActiveSourceCursor } from '@voucha/test-helpers/google-play-recovery'
import { addRecoveryPurchases } from '@voucha/test-helpers/membership-recovery-purchases'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { uuidBefore, uuidAfter } from '@voucha/test-helpers/uuid-before'
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enqueueProcessGooglePlayNotification } from '@queues/memberships/enqueues'
import { memberships } from '@queues/memberships/queues'
import {
  findRecoverableGooglePlayActiveSourceJobs,
  ingestGooglePlayRtdnPush,
  type GooglePlaySubscriptionsV2Client,
} from '@services/memberships/google'
import {
  recoverGooglePlayAcknowledgements,
  recoverGooglePlayActiveSources,
  recoverGooglePlayNotifications,
  processGooglePlayAcknowledgement,
  processGooglePlayActiveSource,
  processGooglePlayNotification,
} from './google-play.mts'
import {
  createTestGooglePlayRecoveryFixture,
  makeSignedTestGoogleOidcTrust,
  makeTestGooglePlayRtdnPush,
} from '@voucha/test-helpers/google-play-recovery-fixtures'
import { withGooglePlay } from '@voucha/test-helpers/google-play-provider-stub'
import { useStoreBilling } from '@voucha/test-helpers/store-billing'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

describe('Google Play RTDN recovery with real PostgreSQL and GlideMQ', () => {
  useStoreBilling()
  afterEach(() => vi.unstubAllEnvs())

  it('restores a lost stable job from PostgreSQL and keeps concurrent recovery deduplicated', async () => {
    const applicationId = `ai.voucha.google-${randomUUID()}`
    const purchaseToken = `google-token-${randomUUID()}`
    const { authorization, trust } = makeSignedTestGoogleOidcTrust()
    const accepted = await ingestGooglePlayRtdnPush({
      rawBody: makeTestGooglePlayRtdnPush({ applicationId, purchaseToken }),
      authorization,
      environment: 'test',
      applicationId,
      trust,
      enqueue: async data => {
        await enqueueProcessGooglePlayNotification(data)
      },
    })
    const jobId = `google-play-notification__${accepted.evidenceId}`

    try {
      const initialJob = await memberships.getJob(jobId)
      if (!initialJob) throw new Error('Expected RTDN ingress to create its stable job')

      // Simulate Valkey losing the accepted job while its committed RTDN evidence remains pending.
      await initialJob.remove()
      await expect(memberships.getJob(jobId)).resolves.toBeNull()

      await expect(recoverGooglePlayNotifications()).resolves.toBeUndefined()
      await Promise.all([recoverGooglePlayNotifications(), recoverGooglePlayNotifications()])

      const purchaseTokenLookupSha256 = createHash('sha256').update(purchaseToken).digest('hex')
      await expect(memberships.getJob(jobId)).resolves.toMatchObject({
        id: jobId,
        name: 'processGooglePlayNotification',
        data: {
          evidenceId: accepted.evidenceId,
          purchaseTokenLookupSha256,
          environment: 'test',
        },
        opts: {
          deduplication: { id: jobId, mode: 'simple' },
          ordering: {
            key: `google-play-token:test:${purchaseTokenLookupSha256}`,
            concurrency: 1,
          },
        },
      })
    } finally {
      const job = await memberships.getJob(jobId)
      await job?.remove()
    }
  })

  it('fans out durable active-source and acknowledgement recovery rows into stable jobs', async () => {
    const fixture = await createTestGooglePlayRecoveryFixture()
    const sourceBucket = Math.floor(Date.now() / (60 * 60 * 1000))
    const sourceJobId = `google-play-active-source__${fixture.sourceId}__${sourceBucket}`
    const acknowledgementJobId = `google-play-acknowledgement__${fixture.acknowledgementId}`

    try {
      await Promise.all([recoverGooglePlayActiveSources(), recoverGooglePlayAcknowledgements()])

      await expect(memberships.getJob(sourceJobId)).resolves.toMatchObject({
        id: sourceJobId,
        name: 'reconcileGooglePlayActiveSource',
        data: { sourceId: fixture.sourceId },
      })
      await expect(memberships.getJob(acknowledgementJobId)).resolves.toMatchObject({
        id: acknowledgementJobId,
        name: 'acknowledgeGooglePlayPurchase',
        data: { acknowledgementId: fixture.acknowledgementId },
      })
    } finally {
      await Promise.all([
        memberships.getJob(sourceJobId).then(job => job?.remove()),
        memberships.getJob(acknowledgementJobId).then(job => job?.remove()),
      ])
    }
  })

  it('enqueues a pending acknowledgement immediately after verification commits', async () => {
    const fixture = await createTestGooglePlayRecoveryFixture()
    const acknowledgementJobId = `google-play-acknowledgement__${fixture.acknowledgementId}`

    try {
      await expect(memberships.getJob(acknowledgementJobId)).resolves.toMatchObject({
        id: acknowledgementJobId,
        name: 'acknowledgeGooglePlayPurchase',
        data: { acknowledgementId: fixture.acknowledgementId },
      })
    } finally {
      await memberships.getJob(acknowledgementJobId).then(job => job?.remove())
    }
  })

  it('acknowledges the owned Google Play purchase named by the job', async () => {
    const fixture = await createTestGooglePlayRecoveryFixture()
    const acknowledged: Array<{
      packageName: string
      subscriptionId: string
      purchaseToken: string
    }> = []
    const client: GooglePlaySubscriptionsV2Client = {
      ...fixture.client,
      acknowledgeSubscription: async options => {
        acknowledged.push(options)
      },
    }
    await withGooglePlay(client, () =>
      processGooglePlayAcknowledgement({ acknowledgementId: fixture.acknowledgementId }),
    )
    expect(acknowledged).toEqual([
      {
        packageName: fixture.applicationId,
        subscriptionId: fixture.productId,
        purchaseToken: fixture.purchaseToken,
      },
    ])
  })

  it('treats missing durable work as a no-op through each configured-client adapter', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL', `tests+google-worker-${randomUUID()}@voucha.ai`)
    vi.stubEnv(
      'GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY',
      privateKey.export({ format: 'pem', type: 'pkcs8' }),
    )

    await expect(
      Promise.all([
        processGooglePlayNotification({ evidenceId: randomUUID() }),
        processGooglePlayActiveSource({ sourceId: randomUUID() }),
        processGooglePlayAcknowledgement({ acknowledgementId: randomUUID() }),
      ]),
    ).resolves.toEqual([undefined, undefined, undefined])
  })
})

describe('Google Play active-source continuation', () => {
  useStoreBilling()
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('pauses above the memberships depth limit and resumes at the same purchase', async () => {
    await Promise.all([createTestAppleRecoveryJob(), createTestAppleRecoveryJob()])
    await withRecoveryPage(async (query, sourceId) => {
      const through = uuidAfter(sourceId)
      const after = uuidBefore(sourceId)
      await addRecoveryPurchases(sourceId, [through], query)
      await setGoogleActiveSourceCursor(after, through, query)
      const add = vi.spyOn(memberships, 'add')
      const bulk = vi.spyOn(memberships, 'addBulk')
      const restore = overrideDynamicConfigFieldsForTest(pagedDispatchConfig, {
        memberships_max_depth: 1,
      })
      try {
        await recoverGooglePlayActiveSources({ continuation: { after, through } }, query)
        expect(bulk).not.toHaveBeenCalled()
        expect(add).not.toHaveBeenCalled()
        await expect(findRecoverableGooglePlayActiveSourceJobs(query)).resolves.toMatchObject({
          previousCursor: after,
          previousUpperBound: through,
        })
      } finally {
        restore()
      }
      await recoverGooglePlayActiveSources({}, query)
      expect(bulk.mock.calls[0]?.[0]).toMatchObject([{ data: { sourceId } }])
      expect(add).toHaveBeenCalledTimes(1)
    })
  })

  it('continues an empty page, stops at the last purchase and ignores a stale retry', async () => {
    await withRecoveryPage(async (query, sourceId) => {
      const skipped = uuidBefore(sourceId)
      await addRecoveryPurchases(sourceId, [skipped], query)
      await setGoogleActiveSourceCursor(uuidBefore(skipped), sourceId, query)
      const add = vi.spyOn(memberships, 'add')
      const bulk = vi.spyOn(memberships, 'addBulk')
      await recoverGooglePlayActiveSources({}, query)
      const continuation = { after: skipped, through: sourceId }
      expect(add).toHaveBeenCalledExactlyOnceWith(
        'recoverGooglePlayActiveSources',
        { continuation },
        expect.objectContaining({
          ordering: { key: 'google-play-active-source-recovery', concurrency: 1 },
        }),
      )
      const next = await add.mock.results[0]?.value
      expect(await memberships.getJob(next.id)).toMatchObject({ data: { continuation } })
      expect(bulk).not.toHaveBeenCalled()
      await recoverGooglePlayActiveSources({ continuation }, query)
      expect(bulk).toHaveBeenCalledTimes(1)
      await recoverGooglePlayActiveSources({ continuation }, query)
      expect(bulk).toHaveBeenCalledTimes(1)
      expect(add).toHaveBeenCalledTimes(1)
    })
  })

  it('does not continue if the checkpoint loses the compare-and-set', async () => {
    await withRecoveryPage(async (query, sourceId, enqueueBulk) => {
      const end = uuidAfter(sourceId)
      await addRecoveryPurchases(sourceId, [end], query)
      await setGoogleActiveSourceCursor(uuidBefore(sourceId), end, query)
      const add = vi.spyOn(memberships, 'add')
      const bulk = vi.spyOn(memberships, 'addBulk')
      bulk.mockImplementationOnce(async (...args) => {
        const added = await Reflect.apply(enqueueBulk, memberships, args)
        await setGoogleActiveSourceCursor(sourceId, end, query)
        return added
      })
      await recoverGooglePlayActiveSources({}, query)
      expect(bulk).toHaveBeenCalledTimes(1)
      expect(add).not.toHaveBeenCalled()
    })
  })
})

async function withRecoveryPage(
  run: (
    query: NonNullable<Parameters<typeof recoverGooglePlayActiveSources>[1]>,
    sourceId: string,
    enqueueBulk: typeof memberships.addBulk,
  ) => Promise<void>,
) {
  const { sourceId } = await createTestGooglePlayRecoveryFixture()
  const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
    source_recovery_batch_size: 1,
  })
  const enqueueBulk = memberships.addBulk
  const add = vi.spyOn(memberships, 'add')
  const bulk = vi.spyOn(memberships, 'addBulk')
  try {
    await withPostgresTransactionForTest(query => run(query, sourceId, enqueueBulk))
  } finally {
    restore()
    const results = await Promise.allSettled(
      [...add.mock.results, ...bulk.mock.results].map(r => r.value),
    )
    const jobs = results.flatMap(r => (r.status === 'fulfilled' ? r.value : [])).flat()
    await Promise.all(jobs.map(async job => job && (await memberships.getJob(job.id))?.remove()))
  }
}
