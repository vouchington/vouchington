import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as invalidateStrict from '@services/entity-cache/invalidate-strict'
import * as cachePurge from '@services/entity-cache/purge'
import {
  createCopyrightRestorationHoldFixture,
  createCounterNoticeRestoreIntent,
} from '@voucha/test-helpers/copyright-restoration-hold-fixtures'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { readTestCopyrightCachePurges } from '@voucha/test-helpers/copyright-cache-purges'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { processCopyrightActionIntent } from '@services/copyright-notices'
import { acceptCopyrightNoticeAndImposeRestriction } from '@services/copyright-notices/restrictions'
import { copyrightActionReconcileProcessors } from './copyright-action-reconcile.mts'

describe('copyright withhold with a failing cache purge', () => {
  beforeEach(() => {
    installTestMediaDeliveryEdge()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('completes the withhold and retries the purge past the attempt limit until it succeeds', async () => {
    const withhold = await restrictedWithhold()
    const ownerInvalidations = vi.spyOn(invalidateStrict, 'invalidatePostStrict')
    const purge = failCdnPurges(7)

    await expect(processCopyrightActionIntent(withhold.id, new Date())).resolves.toBe('applied')
    await expect(withhold.read()).resolves.toMatchObject({ state: 'completed' })
    const [owed] = await readTestCopyrightCachePurges(withhold.id)
    expect(owed).toMatchObject({
      attempt_count: 1,
      completed_at: null,
      is_legal_removal: true,
      last_error_message: 'CDN outage',
    })

    // Not due yet: a sweep at the current time leaves it alone.
    await copyrightActionReconcileProcessors.purges({}, [owed!.id])
    expect(purge).toHaveBeenCalledTimes(1)

    for (let run = 1; run <= 6; run += 1) {
      await expect(sweepAfterDelay(owed!.id, run)).rejects.toThrow(
        'Copyright purges reconciliation failed',
      )
    }
    ownerInvalidations.mockClear()
    await sweepAfterDelay(owed!.id, 7)

    expect(ownerInvalidations).toHaveBeenCalled()
    expect(purge).toHaveBeenLastCalledWith(['legal-removal'])
    const [done] = await readTestCopyrightCachePurges(withhold.id)
    expect(done).toMatchObject({ attempt_count: 8, last_error_message: null })
    expect(done!.completed_at).not.toBeNull()

    // Once confirmed, the purge is not repeated.
    await sweepAfterDelay(owed!.id, 8)
    expect(purge).toHaveBeenCalledTimes(8)
    await expect(processCopyrightActionIntent(withhold.id, new Date())).resolves.toBe('not_claimed')
    await expect(readTestCopyrightCachePurges(withhold.id)).resolves.toHaveLength(1)
  })

  it('restores a withheld image while its purge is still owed, and both purges converge', async () => {
    const withhold = await restrictedWithhold()
    const cdn = failCdnPurges(1)
    await expect(processCopyrightActionIntent(withhold.id, new Date())).resolves.toBe('applied')
    const { now, restore } = await createCounterNoticeRestoreIntent(withhold.restoreInput)

    await expect(processCopyrightActionIntent(restore.id, now)).resolves.toBe('applied')
    const [withholdPurge] = await readTestCopyrightCachePurges(withhold.id)
    expect(withholdPurge!.completed_at).toBeNull()
    const [restorePurge] = await readTestCopyrightCachePurges(restore.id)
    expect(restorePurge).toMatchObject({ is_legal_removal: false })
    expect(restorePurge!.completed_at).not.toBeNull()

    await sweepAfterDelay(withholdPurge!.id, 1)
    const [done] = await readTestCopyrightCachePurges(withhold.id)
    expect(done!.completed_at).not.toBeNull()
    expect(cdn).toHaveBeenCalledTimes(2)
  })

  it('leaves the purge owed when the process stops before the first attempt completes', async () => {
    const withhold = await restrictedWithhold()
    // A claim whose attempt never reports back is what a crash after the outcome commit leaves.
    const attempted = Promise.withResolvers<void>()
    vi.spyOn(cachePurge, 'purgeCacheTags').mockImplementationOnce(() => {
      attempted.resolve()
      return new Promise(() => {})
    })

    void processCopyrightActionIntent(withhold.id, new Date())
    await attempted.promise
    await expect(withhold.read()).resolves.toMatchObject({ state: 'completed' })
    const [owed] = await readTestCopyrightCachePurges(withhold.id)
    expect(owed).toMatchObject({ attempt_count: 1, completed_at: null })

    await sweepAfterDelay(owed!.id, 1)
    const [done] = await readTestCopyrightCachePurges(withhold.id)
    expect(done!.completed_at).not.toBeNull()
  })
})

/** Fails the next `failures` CDN tag purges, then lets the real purge through. */
function failCdnPurges(failures: number) {
  const realPurge = cachePurge.purgeCacheTags
  let failuresLeft = failures
  return vi.spyOn(cachePurge, 'purgeCacheTags').mockImplementation(async (tags, options) => {
    if (failuresLeft > 0) {
      failuresLeft -= 1
      throw new Error('CDN outage')
    }
    await realPurge(tags, options)
  })
}

/** Each run is evaluated past every earlier retry delay. */
function sweepAfterDelay(purgeId: string, run: number) {
  const evaluatedAt = new Date(Date.now() + run * 2 * 60 * 60_000)
  return copyrightActionReconcileProcessors.purges({ evaluatedAt: evaluatedAt.toISOString() }, [
    purgeId,
  ])
}

async function restrictedWithhold() {
  const { aggregate, assessment, claimant, moderator, notice } =
    await createCopyrightRestorationHoldFixture()
  const target = aggregate.targets[0]!
  const restriction = await acceptCopyrightNoticeAndImposeRestriction({
    noticeId: notice.id,
    targetId: target.id,
    assessmentId: assessment.id,
    imposedAt: new Date('2026-07-01T12:00:00.000Z'),
    imposedById: moderator.id,
  })
  const read = async () =>
    (await getCopyrightNoticePrivateAggregate(notice.id))!.actionIntents.find(
      intent => intent.action === 'withhold',
    )!
  return {
    id: (await read()).id,
    read,
    restoreInput: {
      claimant,
      moderator,
      noticeId: notice.id,
      targetId: target.id,
      restrictionId: restriction.id,
      placementRevision: target.placement_revision,
    },
  }
}
