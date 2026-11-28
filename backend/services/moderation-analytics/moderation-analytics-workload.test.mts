import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModeratorAction,
} from '@voucha/test-helpers'
import {
  insertTestModeratorWorkloadDailyTotal,
  insertTestReportingRemovalsBefore,
} from '../../test-helpers/reporting-daily-rollups.mts'
import { getModeratorWorkload } from './moderation-analytics-workload.mts'

describe('getModeratorWorkload', () => {
  it('merges rolling first-day actions, completed daily totals and live today without overlap', async () => {
    const actor = await createTestUser()
    const community = await insertTestCommunity({ createdById: actor.id })
    const now = new Date()
    now.setUTCHours(12, 0, 0, 0)
    const start = new Date(now)
    start.setUTCDate(start.getUTCDate() - 7)
    const completed = new Date(start)
    completed.setUTCDate(completed.getUTCDate() + 1)
    completed.setUTCHours(0, 0, 0, 0)
    const today = new Date(now)
    today.setUTCHours(0, 0, 0, 0)
    for (const [occurredAt, actionType] of [
      [start, 'approve'],
      [completed, 'remove'],
      [today, 'approve'],
    ] as const) {
      await insertTestModeratorAction({
        actorId: actor.id,
        communityId: community.id,
        occurredAt,
        actionType,
      })
    }
    await insertTestReportingRemovalsBefore(actor.id, community.id, start)
    for (const [date, actionType, count] of [
      [start, 'remove', 50],
      [completed, 'remove', 1],
    ] as const) {
      await insertTestModeratorWorkloadDailyTotal({
        day: date.toISOString().slice(0, 10),
        communityId: community.id,
        actorUserId: actor.id,
        actionType,
        count,
      })
    }

    const workload = await getModeratorWorkload(
      start,
      { type: 'community', communityId: community.id },
      now,
    )
    expect(workload.users).toEqual({})
    expect(workload.moderators).toEqual([
      {
        actor_user_id: actor.id,
        total: 3,
        counts: { approve: 2, remove: 1 },
        weekly_counts: expect.any(Array),
      },
    ])
    const firstMonday = new Date(start)
    firstMonday.setUTCDate(firstMonday.getUTCDate() - ((firstMonday.getUTCDay() + 6) % 7))
    const lastMonday = new Date(today)
    lastMonday.setUTCDate(lastMonday.getUTCDate() - ((lastMonday.getUTCDay() + 6) % 7))
    const completedMonday = new Date(completed)
    completedMonday.setUTCDate(
      completedMonday.getUTCDate() - ((completedMonday.getUTCDay() + 6) % 7),
    )
    expect(workload.moderators[0]!.weekly_counts).toEqual(
      [
        { date: firstMonday.toISOString().slice(0, 10), type: 'approve', count: 1 },
        { date: completedMonday.toISOString().slice(0, 10), type: 'remove', count: 1 },
        { date: lastMonday.toISOString().slice(0, 10), type: 'approve', count: 1 },
      ].toSorted((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type)),
    )
    const todayWorkload = await getModeratorWorkload(
      today,
      { type: 'community', communityId: community.id },
      now,
    )
    expect(todayWorkload.moderators).toEqual([
      expect.objectContaining({ actor_user_id: actor.id, total: 1, counts: { approve: 1 } }),
    ])
  })

  it('scopes community workload to the requested community with exact top-ten and tie order', async () => {
    const owner = await createTestUser()
    const [targetCommunity, otherCommunity] = await Promise.all([
      insertTestCommunity({ createdById: owner.id }),
      insertTestCommunity({ createdById: owner.id }),
    ])
    const actors = await Promise.all(Array.from({ length: 12 }, () => createTestUser()))
    const {
      now,
      start,
      completedDayKey,
      beforeWindowDayKey,
      atCompletedEndDayKey,
      preWindowAt,
      liveAt,
    } = createFixedWorkloadWindow()

    await Promise.all([
      ...actors.flatMap((actor, index) => {
        const targetRollup = Math.floor(index / 2) + 1
        return [
          insertTestModeratorWorkloadDailyTotal({
            day: completedDayKey,
            communityId: targetCommunity.id,
            actorUserId: actor.id,
            actionType: 'warn',
            count: targetRollup,
          }),
          insertTestModeratorAction({
            actorId: actor.id,
            communityId: targetCommunity.id,
            occurredAt: liveAt,
            actionType: 'ban',
          }),
          insertTestModeratorWorkloadDailyTotal({
            day: completedDayKey,
            communityId: otherCommunity.id,
            actorUserId: actor.id,
            actionType: 'warn',
            count: 500,
          }),
          insertTestModeratorAction({
            actorId: actor.id,
            communityId: otherCommunity.id,
            occurredAt: liveAt,
            actionType: 'remove',
          }),
        ]
      }),
      insertTestModeratorWorkloadDailyTotal({
        day: beforeWindowDayKey,
        communityId: targetCommunity.id,
        actorUserId: actors[0]!.id,
        actionType: 'warn',
        count: 500,
      }),
      insertTestModeratorWorkloadDailyTotal({
        day: atCompletedEndDayKey,
        communityId: targetCommunity.id,
        actorUserId: actors[0]!.id,
        actionType: 'warn',
        count: 500,
      }),
      insertTestModeratorAction({
        actorId: actors[0]!.id,
        communityId: targetCommunity.id,
        occurredAt: preWindowAt,
        actionType: 'remove',
      }),
    ])

    const workload = await getModeratorWorkload(
      start,
      { type: 'community', communityId: targetCommunity.id },
      now,
    )
    const expected = actors
      .map((actor, index) => {
        const warn = Math.floor(index / 2) + 1
        return {
          actor_user_id: actor.id,
          total: warn + 1,
          counts: { ban: 1, warn },
        }
      })
      .toSorted(
        (a, b) =>
          b.total - a.total ||
          (a.actor_user_id < b.actor_user_id ? -1 : a.actor_user_id > b.actor_user_id ? 1 : 0),
      )
      .slice(0, 10)

    expect(
      workload.moderators.map(({ actor_user_id, total, counts }) => ({
        actor_user_id,
        total,
        counts,
      })),
    ).toEqual(expected)
  })

  it('keeps the separate global rollup projection without counting community-scoped rollups', async () => {
    const actor = await createTestUser()
    const community = await insertTestCommunity({ createdById: actor.id })
    const { now, start, completedDayKey, liveAt } = createFixedWorkloadWindow()

    await Promise.all([
      insertTestModeratorWorkloadDailyTotal({
        day: completedDayKey,
        communityId: null,
        actorUserId: actor.id,
        actionType: 'warn',
        count: 100_000,
      }),
      insertTestModeratorWorkloadDailyTotal({
        day: completedDayKey,
        communityId: community.id,
        actorUserId: actor.id,
        actionType: 'warn',
        count: 500_000,
      }),
      insertTestModeratorAction({
        actorId: actor.id,
        communityId: community.id,
        occurredAt: liveAt,
        actionType: 'approve',
      }),
    ])

    const globalWorkload = await getModeratorWorkload(start, { type: 'global' }, now)
    expect(globalWorkload.moderators.find(entry => entry.actor_user_id === actor.id)).toEqual(
      expect.objectContaining({
        actor_user_id: actor.id,
        total: 100_001,
        counts: { approve: 1, warn: 100_000 },
      }),
    )
  })

  it('merges mid-day firstPartial live actions, completed global rollups, and today for global scope', async () => {
    const actor = await createTestUser()
    const community = await insertTestCommunity({ createdById: actor.id })
    const { now, start, startDayKey, completedDayKey, liveAt } = createFixedWorkloadWindow(12)
    const firstPartialActionAt = new Date(start.getTime() + 60_000)

    await insertTestReportingRemovalsBefore(actor.id, community.id, start)
    await Promise.all([
      insertTestModeratorAction({
        actorId: actor.id,
        communityId: community.id,
        occurredAt: firstPartialActionAt,
        actionType: 'ban',
      }),
      insertTestModeratorAction({
        actorId: actor.id,
        communityId: community.id,
        occurredAt: liveAt,
        actionType: 'approve',
      }),
      insertTestModeratorWorkloadDailyTotal({
        day: startDayKey,
        communityId: null,
        actorUserId: actor.id,
        actionType: 'remove',
        count: 50_000,
      }),
      insertTestModeratorWorkloadDailyTotal({
        day: completedDayKey,
        communityId: null,
        actorUserId: actor.id,
        actionType: 'warn',
        count: 100_000,
      }),
      insertTestModeratorWorkloadDailyTotal({
        day: completedDayKey,
        communityId: community.id,
        actorUserId: actor.id,
        actionType: 'warn',
        count: 500_000,
      }),
    ])

    const globalWorkload = await getModeratorWorkload(start, { type: 'global' }, now)
    expect(globalWorkload.moderators.find(entry => entry.actor_user_id === actor.id)).toEqual(
      expect.objectContaining({
        actor_user_id: actor.id,
        total: 100_002,
        counts: { approve: 1, ban: 1, warn: 100_000 },
      }),
    )
  })
})

function createFixedWorkloadWindow(startHourUtc = 0) {
  const now = new Date('2026-05-22T12:00:00.000Z')
  const start = new Date(Date.UTC(2026, 4, 15, startHourUtc, 0, 0, 0))
  return {
    now,
    start,
    startDayKey: '2026-05-15',
    completedDayKey: '2026-05-16',
    beforeWindowDayKey: '2026-05-14',
    atCompletedEndDayKey: '2026-05-22',
    preWindowAt: new Date('2026-05-14T12:00:00.000Z'),
    liveAt: new Date('2026-05-22T08:00:00.000Z'),
  }
}
