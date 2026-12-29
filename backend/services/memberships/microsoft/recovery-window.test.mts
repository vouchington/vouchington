import { afterEach, describe, expect, it, vi } from 'vitest'
import { write } from '@data-stores/psql'
import { membershipWorkConfig, getMicrosoftStoreRecoveryDays } from '../work-limits.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { softDeleteTestUserAndWaitBeforeCommit } from '@voucha/test-helpers/entities/users-lifecycle'
import { createActiveMicrosoftStoreFixture } from '@voucha/test-helpers/microsoft-store-source-fixture'
import {
  getTestPendingMicrosoftStoreVerification,
  setMicrosoftSourcePaidThrough,
} from '@voucha/test-helpers/microsoft-store-memberships'
import * as httpDispatchers from '../../../modules/utils/http.mts'
import { getSourceContext } from './source-recovery-context.mts'
import { renewAndReconcileMicrosoftStoreSource } from './source-recovery.mts'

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

  it('admits a purchase just inside the default window until the configured window shrinks', async () => {
    const { sourceId } = await createActiveMicrosoftStoreFixture()
    await setMicrosoftSourcePaidThrough(sourceId, new Date(Date.now() - 90 * DAY + 60_000))
    await expect(getSourceContext(sourceId, write)).resolves.toMatchObject({ sourceId })
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      microsoft_store_recovery_days: 60,
    })
    try {
      await expect(getSourceContext(sourceId, write)).resolves.toBeNull()
    } finally {
      restore()
    }
  })

  it.each([null, new Date(Date.now() + DAY)])(
    'keeps an active source with end %s until it lapses and ages out',
    async end => {
      const { sourceId } = await createActiveMicrosoftStoreFixture()
      await setMicrosoftSourcePaidThrough(sourceId, end)
      await expect(getSourceContext(sourceId, write)).resolves.toMatchObject({ sourceId })
      await setMicrosoftSourcePaidThrough(sourceId, new Date(Date.now() - 91 * DAY))
      await expect(getSourceContext(sourceId, write)).resolves.toBeNull()
    },
  )
})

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
