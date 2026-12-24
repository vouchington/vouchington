import * as analytics from '../../services/moderation-analytics/index.mts'
import { getModerationAnalyticsWorkLimit } from '../../services/moderation-analytics/work-limits.mts'
import { expect, onTestFinished, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createDynamicConfigRegistry } from 'valkyries/dynamic-config'
import { dynamicConfigRegistry } from '../../services/dynamic-config-admin/index.mts'
import { insertConfigHistoryAt } from '../history-retention-seeds.mts'
import { acquireTestModerationTransparencyDateReservation } from '../entities/moderation-transparency-date-reservation.mts'
import { insertTestReleasedModerationTransparencyRollupRow } from '../entities/moderation-transparency-rollups.mts'
import { createTestUsersDirect } from '../entities/users-direct-batches.mts'
import {
  deleteTestModeratorWorkloadDailyTotals,
  insertTestModeratorWorkloadDailyTotal,
} from '../reporting-daily-rollups.mts'

export async function seedGlobalTransparency() {
  const window = await acquireTestModerationTransparencyDateReservation()
  onTestFinished(() => window.release())
  const occurredAt = new Date(window.now.getTime() - 7 * 86400000)
  const bucket = { metric: 'appeals', category: 'accept', count: 25 } as const
  await insertTestReleasedModerationTransparencyRollupRow({ occurredAt, ...bucket })
  // Moving the whole worker clock would expire the authenticated session.
  // Pass the reserved time only to the real projection, preserving range and cursor.
  const project = analytics.getModerationTransparency
  const clock = vi
    .spyOn(analytics, 'getModerationTransparency')
    .mockImplementation((range, _now, after) => project(range, window.now, after))
  onTestFinished(() => {
    clock.mockRestore()
  })
  const date = occurredAt.toISOString().slice(0, 10)
  return (body: unknown) =>
    expect(body).toHaveProperty('buckets', expect.arrayContaining([{ date, ...bucket }]))
}

/**
 * Fills the global moderator leaderboard and returns its user ids in ranked order.
 *
 * Every budget file seeds and removes ranked moderators in the same database while the others run.
 * One taking a place between the cold and warm requests would add a profile lookup, so these
 * actors take every place with a count no other fixture reaches.
 */
export async function seedGlobalModeratorRanking() {
  const actors = await createTestUsersDirect(
    getModerationAnalyticsWorkLimit('leaderboard_page_size'),
  )
  // Equal totals rank by user id.
  const ids = actors.map(actor => actor.id).toSorted()
  onTestFinished(() => deleteTestModeratorWorkloadDailyTotals(ids))
  // Use a completed day: today's actions leave the leaderboard when midnight UTC passes.
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  await Promise.all(
    ids.map(actorUserId =>
      insertTestModeratorWorkloadDailyTotal({
        day,
        communityId: null,
        actorUserId,
        actionType: 'approve',
        count: 1_000_000,
      }),
    ),
  )
  return ids
}

export async function seedConfigHistory() {
  // History filters by URL namespace even when the underlying config key is isolated.
  const namespace = `budget-${randomUUID()}`
  const original = { ...dynamicConfigRegistry }
  const entry = original.get('feature-flags')!
  const registry = createDynamicConfigRegistry([...original.entries, { ...entry, namespace }])
  Object.assign(dynamicConfigRegistry, registry)
  onTestFinished(() => {
    Object.assign(dynamicConfigRegistry, original)
  })
  const id = await insertConfigHistoryAt(namespace, new Date(), {
    memberships: { before: false, after: true },
  })
  return {
    url: `/api/v1/dynamic-config/namespaces/${namespace}/history`,
    check(body: unknown) {
      expect(body).toHaveProperty(
        'history',
        expect.arrayContaining([
          expect.objectContaining({
            id,
            namespace,
            changed_fields: { memberships: { previous: false, next: true } },
          }),
        ]),
      )
    },
  }
}
