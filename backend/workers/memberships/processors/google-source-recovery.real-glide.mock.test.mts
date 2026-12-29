import { afterEach, describe, expect, it, vi } from 'vitest'
import { memberships } from '@queues/memberships/queues'
import { membershipWorkConfig } from '@services/memberships/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestGooglePlayRecoveryFixture } from '@voucha/test-helpers/google-play-recovery-fixtures'
import { setGoogleActiveSourceCursor } from '@voucha/test-helpers/google-play-recovery'
import { addRecoveryPurchases } from '@voucha/test-helpers/membership-recovery-purchases'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { uuidBefore, uuidAfter } from '@voucha/test-helpers/uuid-before'
import { useStoreBilling } from '@voucha/test-helpers/store-billing'
import { recoverGooglePlayActiveSources } from './google-play.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

describe('Google Play active-source continuation', () => {
  useStoreBilling()
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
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
