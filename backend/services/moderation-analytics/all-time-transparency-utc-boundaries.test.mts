import crypto from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  acquireTestModerationTransparencyDateReservation,
  createTestUser,
  deleteTestAgentModerations,
  deleteTestModeratorActions,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestModeratorAction,
  insertTestPost,
} from '@voucha/test-helpers'
import { releaseTestWindowRange } from '@voucha/test-helpers/moderation-transparency-release-ranges'
import {
  hasOlderCommunityTransparencyEvents,
  hasOlderGlobalTransparencyEvents,
} from './all-time-transparency-pages.mts'
import {
  getCommunityModerationTransparency,
  getModerationTransparency,
} from './get-moderation-transparency.mts'
import { releaseModerationTransparencyRange } from './release-moderation-transparency-days.mts'
import { getCompleteDailyCohortCutoff } from './sanitize-moderation-transparency.mts'

const TIMEZONES = ['UTC', 'America/Los_Angeles', 'Asia/Tokyo'] as const

describe('moderation transparency UTC calendar boundaries', () => {
  it('keeps global and community pages and older-page probes identical across timezones', async () => {
    const reservedNow = await uniqueTransparencyNow()
    const year = reservedNow.getUTCFullYear()
    const now = new Date(Date.UTC(year, 1, 3, 12))
    const cutoff = getCompleteDailyCohortCutoff(now)
    const page1Start = new Date(Date.UTC(year - 1, 1, 1, 0, 0, 0, 0))
    const page2LastDayStart = new Date(Date.UTC(year - 1, 0, 31, 0, 0, 0, 0))
    const page1FirstDay = new Date(Date.UTC(year - 1, 1, 1, 12))
    const page2LastDay = new Date(Date.UTC(year - 1, 0, 31, 12))
    const [owner, author, moderator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const community = await insertTestCommunity({ createdById: owner.id })
    const prompt = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
    })
    const moderationIds: string[] = []
    const moderatorActionIds: string[] = []
    onTestFinished(async () => {
      await deleteTestModeratorActions(moderatorActionIds)
      await deleteTestAgentModerations(moderationIds)
    })
    const posts = await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        insertTestPost({
          title: `UTC month boundary cohort ${index}`,
          slug: `utc-month-boundary-cohort-${crypto.randomUUID()}`,
          createdById: author.id,
          markdown: 'UTC month boundary transparency fixture.',
          communityId: community.id,
        }),
      ),
    )
    await Promise.all([
      ...posts.slice(0, 20).map(async (postId, occurredAtSequence) => {
        moderationIds.push(
          await insertTestAgentModeration({
            postId,
            promptId: prompt.id,
            agentId: prompt.agent_id,
            occurredAt: page1FirstDay,
            occurredAtSequence,
          }),
        )
      }),
      ...posts.slice(20).map(async (postId, occurredAtSequence) => {
        moderationIds.push(
          await insertTestAgentModeration({
            postId,
            promptId: prompt.id,
            agentId: prompt.agent_id,
            occurredAt: page2LastDay,
            occurredAtSequence: 100 + occurredAtSequence,
          }),
        )
      }),
      ...Array.from({ length: 20 }, async (_, occurredAtSequence) => {
        const action = await insertTestModeratorAction({
          actorId: moderator.id,
          actionType: 'approve',
          occurredAt: page1FirstDay,
          occurredAtSequence,
        })
        moderatorActionIds.push(action.id)
      }),
      ...Array.from({ length: 20 }, async (_, occurredAtSequence) => {
        const action = await insertTestModeratorAction({
          actorId: moderator.id,
          actionType: 'remove',
          occurredAt: page2LastDay,
          occurredAtSequence: 100 + occurredAtSequence,
        })
        moderatorActionIds.push(action.id)
      }),
    ])

    await releaseModerationTransparencyRange(...releaseTestWindowRange(now))

    const shortRangeEndNow = new Date(Date.UTC(year - 1, 1, 3, 12))
    const shortRangeStartNow = new Date(Date.UTC(year - 1, 1, 10, 12))
    const globalCursors: string[] = []
    const globalPage2HasOlder: boolean[] = []
    const communityCursors: string[] = []
    for (const tz of TIMEZONES) {
      await withProcessTimezone(tz, async () => {
        const globalPage1 = await getModerationTransparency('all', now)
        expect(globalPage1.buckets).toContainEqual(monthlyActionBucket(page1FirstDay, 'approve'))
        expect(globalPage1.buckets).not.toContainEqual(
          expect.objectContaining({ category: 'remove' }),
        )
        expect(globalPage1.next_cursor).toEqual(expect.any(String))
        globalCursors.push(globalPage1.next_cursor!)

        const globalPage2 = await getModerationTransparency('all', now, globalPage1.next_cursor)
        expect(globalPage2.buckets).toContainEqual(monthlyActionBucket(page2LastDay, 'remove'))
        expect(globalPage2.buckets).not.toContainEqual(
          expect.objectContaining({ category: 'approve' }),
        )
        globalPage2HasOlder.push(Boolean(globalPage2.next_cursor))

        const communityPage1 = await getCommunityModerationTransparency(community.id, 'all', now)
        expect(communityPage1.buckets).toEqual([
          {
            date: `${page1FirstDay.toISOString().slice(0, 7)}-01`,
            metric: 'automated_moderation',
            category: 'community_ai',
            count: 20,
          },
        ])
        expect(communityPage1.next_cursor).toEqual(expect.any(String))
        communityCursors.push(communityPage1.next_cursor!)

        const communityPage2 = await getCommunityModerationTransparency(
          community.id,
          'all',
          now,
          communityPage1.next_cursor,
        )
        expect(communityPage2.buckets).toEqual([
          {
            date: `${page2LastDay.toISOString().slice(0, 7)}-01`,
            metric: 'automated_moderation',
            category: 'community_ai',
            count: 20,
          },
        ])
        expect(communityPage2.next_cursor).toBeUndefined()

        const globalShortStart = await getModerationTransparency('7d', shortRangeStartNow)
        expect(globalShortStart.buckets).toContainEqual(dailyActionBucket(page1FirstDay, 'approve'))
        expect(globalShortStart.buckets).not.toContainEqual(
          expect.objectContaining({ category: 'remove' }),
        )
        const communityShortStart = await getCommunityModerationTransparency(
          community.id,
          '7d',
          shortRangeStartNow,
        )
        expect(communityShortStart.buckets).toEqual([
          {
            date: page1FirstDay.toISOString().slice(0, 10),
            metric: 'automated_moderation',
            category: 'community_ai',
            count: 20,
          },
        ])

        const globalShortEnd = await getModerationTransparency('7d', shortRangeEndNow)
        expect(globalShortEnd.buckets).toContainEqual(dailyActionBucket(page2LastDay, 'remove'))
        expect(globalShortEnd.buckets).not.toContainEqual(
          expect.objectContaining({ category: 'approve' }),
        )
        const communityShortEnd = await getCommunityModerationTransparency(
          community.id,
          '7d',
          shortRangeEndNow,
        )
        expect(communityShortEnd.buckets).toEqual([
          {
            date: page2LastDay.toISOString().slice(0, 10),
            metric: 'automated_moderation',
            category: 'community_ai',
            count: 20,
          },
        ])

        await expect(hasOlderGlobalTransparencyEvents(page1Start, cutoff)).resolves.toBe(true)
        await expect(
          hasOlderCommunityTransparencyEvents(community.id, page1Start, cutoff),
        ).resolves.toBe(true)
        await expect(
          hasOlderCommunityTransparencyEvents(community.id, page2LastDayStart, cutoff),
        ).resolves.toBe(false)
      })
    }

    expect(new Set(globalCursors).size).toBe(1)
    expect(new Set(globalPage2HasOlder).size).toBe(1)
    expect(new Set(communityCursors).size).toBe(1)
  })
})

function monthlyActionBucket(date: Date, category: string) {
  return {
    date: `${date.toISOString().slice(0, 7)}-01`,
    metric: 'moderation_actions',
    category,
    count: 20,
  }
}

function dailyActionBucket(date: Date, category: string) {
  return {
    date: date.toISOString().slice(0, 10),
    metric: 'moderation_actions',
    category,
    count: 20,
  }
}

// Relies on backend Vitest projects running in the forks pool so process.env.TZ stays isolated.
async function withProcessTimezone<T>(tz: string, fn: () => Promise<T>): Promise<T> {
  const previous = process.env.TZ
  process.env.TZ = tz
  try {
    return await fn()
  } finally {
    if (previous === undefined) {
      delete process.env.TZ
    } else {
      process.env.TZ = previous
    }
  }
}

async function uniqueTransparencyNow(): Promise<Date> {
  const reservation = await acquireTestModerationTransparencyDateReservation()
  onTestFinished(() => reservation.release())
  return reservation.now
}
