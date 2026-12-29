import { addRecoveryPurchases } from '@voucha/test-helpers/membership-recovery-purchases'
import { uuidAfter, uuidBefore } from '@voucha/test-helpers/uuid-before'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memberships } from '@queues/memberships/queues'
import { membershipWorkConfig, getMicrosoftStoreRecoveryDays } from '../work-limits.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { softDeleteTestUserAndWaitBeforeCommit } from '@voucha/test-helpers/entities/users-lifecycle'
import { createActiveMicrosoftStoreFixture } from '@voucha/test-helpers/microsoft-store-source-fixture'
import {
  withMicrosoftRecoveryCursor,
  getTestPendingMicrosoftStoreVerification,
  setMicrosoftSourcePaidThrough,
} from '@voucha/test-helpers/microsoft-store-memberships'
import * as httpDispatchers from '../../../modules/utils/http.mts'
import {
  advanceMicrosoftStoreSourceRecoveryCursor,
  findRecoverableMicrosoftStoreSourceJobs,
  renewAndReconcileMicrosoftStoreSource,
} from './source-recovery.mts'

const DAY = 86_400_000

describe('Microsoft Store recovery window', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it.each([
    [1, 30],
    [365, 365],
    [366, 90],
  ])('bounds the configured window of %i days to %i', (days, expected) => {
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      microsoft_store_recovery_days: days,
    })
    try {
      expect(getMicrosoftStoreRecoveryDays()).toBe(expected)
    } finally {
      restore()
    }
  })

  it('advances through empty pages to the next eligible purchase', async () => {
    const { sourceId } = await createActiveMicrosoftStoreFixture()
    const ids = [sourceId]
    for (let i = 0; i < 6; i++) ids.push(uuidAfter(ids[i]!))
    await addRecoveryPurchases(sourceId, ids.slice(1))
    const aged = new Date(Date.now() - 91 * DAY)
    await Promise.all(ids.slice(0, 6).map(id => setMicrosoftSourcePaidThrough(id, aged)))
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      source_recovery_batch_size: 2,
    })
    try {
      await withMicrosoftRecoveryCursor(
        { cursor: uuidBefore(sourceId), upperBound: ids[6]! },
        async query => {
          for (const nextCursor of [ids[1], ids[3], ids[5]]) {
            const batch = await findRecoverableMicrosoftStoreSourceJobs(query)
            expect(batch).toMatchObject({ sourceIds: [], nextCursor, completesSweep: false })
            expect(await advanceMicrosoftStoreSourceRecoveryCursor(batch, query)).toBe(true)
          }
          await expect(findRecoverableMicrosoftStoreSourceJobs(query)).resolves.toMatchObject({
            sourceIds: [ids[6]],
            completesSweep: true,
          })
        },
      )
    } finally {
      restore()
    }
  })

  it('stops a queued job after account deletion', async () => {
    const fixture = await createActiveMicrosoftStoreFixture(1)
    await softDeleteTestUserAndWaitBeforeCommit(fixture.userId, Promise.resolve())
    const fetch = await processQueuedSource(fixture)
    expect(fetch).not.toHaveBeenCalled()
    await expect(getTestPendingMicrosoftStoreVerification(fixture)).resolves.toBeNull()
  })

  it('stops a queued job just beyond the default window', async () => {
    const fixture = await createActiveMicrosoftStoreFixture(1)
    await setMicrosoftSourcePaidThrough(fixture.sourceId, new Date(Date.now() - 90 * DAY - 60_000))
    const fetch = await processQueuedSource(fixture)
    expect(fetch).not.toHaveBeenCalled()
    await expect(getTestPendingMicrosoftStoreVerification(fixture)).resolves.toBeNull()
  })

  it('admits a purchase just inside 90 days only when the configured window covers it', async () => {
    const fixture = await createActiveMicrosoftStoreFixture()
    await setMicrosoftSourcePaidThrough(fixture.sourceId, new Date(Date.now() - 90 * DAY + 60_000))
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      microsoft_store_recovery_days: 60,
    })
    try {
      await renewAndReconcileMicrosoftStoreSource(fixture)
      await expect(getTestPendingMicrosoftStoreVerification(fixture)).resolves.toBeNull()
    } finally {
      restore()
    }
    await expect(admitVerification(fixture)).resolves.toBe(true)
  })

  it.each([null, new Date(Date.now() + DAY)])(
    'resumes recovery when an aged-out source becomes active with end %s',
    async end => {
      const fixture = await createActiveMicrosoftStoreFixture()
      await setMicrosoftSourcePaidThrough(fixture.sourceId, new Date(Date.now() - 91 * DAY))
      await renewAndReconcileMicrosoftStoreSource(fixture)
      await expect(getTestPendingMicrosoftStoreVerification(fixture)).resolves.toBeNull()
      await setMicrosoftSourcePaidThrough(fixture.sourceId, end)
      await expect(admitVerification(fixture)).resolves.toBe(true)
    },
  )
})

async function admitVerification(
  fixture: Awaited<ReturnType<typeof createActiveMicrosoftStoreFixture>>,
) {
  await renewAndReconcileMicrosoftStoreSource(fixture)
  const id = await getTestPendingMicrosoftStoreVerification(fixture)
  if (!id) return false
  const job = await memberships.getJob(id)
  await job?.remove()
  return job != null
}

async function processQueuedSource(
  fixture: Awaited<ReturnType<typeof createActiveMicrosoftStoreFixture>>,
) {
  const fetch = vi
    .fn<ReturnType<typeof httpDispatchers.getExternalFetch>>()
    .mockRejectedValue(new Error('Unexpected renewal'))
  vi.spyOn(httpDispatchers, 'getExternalFetch').mockReturnValue(fetch)
  await renewAndReconcileMicrosoftStoreSource({ sourceId: fixture.sourceId })
  return fetch
}
