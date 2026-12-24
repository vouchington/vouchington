import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as rssSnapshotGeneration from '@services/entity-cache/rss-snapshot-generation'
import {
  getImagePlacementForCopyright,
  withholdImagePlacementForCopyright,
} from '@services/images/placements'
import { appendTestCopyrightNoticeSubmission } from '@voucha/test-helpers/copyright-notice-submissions'
import {
  createCopyrightRestorationHoldFixture,
  createCounterNoticeRestoreIntent,
} from '@voucha/test-helpers/copyright-restoration-hold-fixtures'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { readTestCopyrightCachePurges } from '@voucha/test-helpers/copyright-cache-purges'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import * as copyrightCache from './action-delivery-cache.mts'
import { runCopyrightCachePurge } from './action-delivery-cache-purge.mts'
import { processCopyrightActionIntent } from './index.mts'
import { acceptCopyrightNoticeAndImposeRestriction } from './restrictions.mts'

describe('copyright legal-removal surfaces', () => {
  beforeEach(() => {
    installTestMediaDeliveryEdge()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps the purge owed until the RSS snapshot generation advances', async () => {
    const scene = await restrictedScene()
    // The generation key is process-wide and sibling legal-removal tests advance it, so assert on
    // this case's own invalidation calls instead of comparing generation values.
    const invalidation = vi
      .spyOn(rssSnapshotGeneration, 'invalidateRssSnapshotsForLegalRemoval')
      .mockRejectedValueOnce(new Error('generation outage'))
    const now = new Date()

    await expect(processCopyrightActionIntent(scene.withhold.id, now)).resolves.toBe('applied')
    expect(await getActionIntent(scene.notice.id, 'withhold')).toMatchObject({
      state: 'completed',
    })
    const [owed] = await readTestCopyrightCachePurges(scene.withhold.id)
    expect(owed).toMatchObject({ completed_at: null, last_error_message: 'generation outage' })

    await expect(
      runCopyrightCachePurge(owed!.id, new Date(now.getTime() + 2 * 60_000)),
    ).resolves.toBe(true)
    const [done] = await readTestCopyrightCachePurges(scene.withhold.id)
    expect(done!.completed_at).not.toBeNull()
    expect(invalidation).toHaveBeenCalledTimes(2)
    await expect(invalidation.mock.results[1]!.value).resolves.toBeUndefined()
  })

  it.each(['placement changed', 'blocker admitted'] as const)(
    'evicts legal-removal surfaces once a restore denied after delivery commits (%s)',
    async scenario => {
      const scene = await restrictedScene()
      await expect(processCopyrightActionIntent(scene.withhold.id, new Date())).resolves.toBe(
        'applied',
      )
      const { now, restore } = await createCounterNoticeRestoreIntent({
        claimant: scene.claimant,
        noticeId: scene.notice.id,
        moderator: scene.moderator,
        targetId: scene.target.id,
        restrictionId: scene.restriction.id,
        placementRevision: scene.target.placement_revision,
      })
      const invalidation = vi
        .spyOn(rssSnapshotGeneration, 'invalidateRssSnapshotsForLegalRemoval')
        .mockRejectedValueOnce(new Error('generation outage'))
      const evictions = vi.spyOn(copyrightCache, 'invalidateCopyrightLegalRemovalSurfaces')

      await expect(
        processCopyrightActionIntent(restore.id, now, {
          // Denies the restore between preparation and finalization.
          publishStagedMediaDeliveryRecord: async () => {
            if (scenario === 'blocker admitted') {
              await appendTestCopyrightNoticeSubmission({
                noticeId: scene.notice.id,
                kind: 'court_or_ccb_hold',
                receivedAt: now,
                sourceKind: 'email',
                submittedByUserId: null,
                bodyCiphertext: `filing-${crypto.randomUUID()}`,
              })
              return
            }
            const current = await getImagePlacementForCopyright(scene.target.placement_id)
            if (!current) throw new Error('restored placement disappeared')
            await withholdImagePlacementForCopyright({
              placementId: current.placementId,
              expectedRevision: current.revision,
            })
          },
        }),
      ).resolves.toBe('stale')

      // Only the denial evicts: the restore never completed, so it never evicted on its own.
      expect(evictions).toHaveBeenCalledExactlyOnceWith({
        placement_id: scene.target.placement_id,
        action: 'withhold',
      })
      expect(await getActionIntent(scene.notice.id, 'restore')).toMatchObject({
        state: scenario === 'blocker admitted' ? 'blocked' : 'stale',
      })
      expect(invalidation).toHaveBeenCalledTimes(1)
      // The failed eviction leaves the denial's purge owed without holding the outcome back.
      const [owed] = await readTestCopyrightCachePurges(restore.id)
      expect(owed).toMatchObject({
        is_legal_removal: true,
        completed_at: null,
        last_error_message: 'generation outage',
      })
      await expect(
        runCopyrightCachePurge(owed!.id, new Date(Date.now() + 2 * 60_000)),
      ).resolves.toBe(true)
    },
  )
})

async function restrictedScene() {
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
  const withhold = (await getActionIntent(notice.id, 'withhold'))!
  return { claimant, moderator, notice, restriction, target, withhold }
}

async function getActionIntent(noticeId: string, action: 'withhold' | 'restore') {
  return (await getCopyrightNoticePrivateAggregate(noticeId))?.actionIntents.find(
    intent => intent.action === action,
  )
}
