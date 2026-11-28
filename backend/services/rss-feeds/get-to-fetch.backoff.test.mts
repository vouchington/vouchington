import { describe, expect, it, onTestFinished } from 'vitest'
import {
  deleteRssFeedsByIds,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers/entities/rss-feeds'
import {
  updateRssFeedFailedTiming,
  updateRssFeedTiming,
} from '@voucha/test-helpers/entities/rss-feeds-state'
import { openTestHostnameNetworkBackoff } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { uuidBefore } from '@voucha/test-helpers/uuid-before'
import {
  FAILING_DISPATCH_LANE,
  getRssFeedByIdToFetch,
  getRssFeedsToFetch,
  type RssFeedDispatchCursor,
} from './get-to-fetch.mts'

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

async function seedBackedOffPrefix(
  lane: 5 | typeof FAILING_DISPATCH_LANE,
  asOf: Date,
  backedOffCount: number,
  eligibleCount: number,
): Promise<{
  backedOffIds: string[]
  eligibleIds: string[]
  startCursor: RssFeedDispatchCursor
}> {
  const total = backedOffCount + eligibleCount
  const feeds = await Promise.all(Array.from({ length: total }, () => insertTestRssFeedDirect({})))
  const ids = feeds.map(feed => feed.id).toSorted()
  onTestFinished(() => deleteRssFeedsByIds(ids))
  const baseMs = asOf.getTime() - 48 * 60 * 60_000
  const stamp = lane === 5 ? updateRssFeedTiming : updateRssFeedFailedTiming
  await Promise.all(ids.map((id, index) => stamp(id, new Date(baseMs + index * 1000))))
  const backedOffIds = ids.slice(0, backedOffCount)
  const eligibleIds = ids.slice(backedOffCount)
  const backedOffRows = await Promise.all(
    backedOffIds.map(id => getRssFeedByIdToFetch(id, { ttl: 0 })),
  )
  await Promise.all(backedOffRows.map(row => openTestHostnameNetworkBackoff(row!.url_hostname_id)))
  const startTs = new Date(baseMs - 1000).toISOString()
  const startCursor: RssFeedDispatchCursor =
    lane === 5
      ? {
          lane,
          afterLastSucceededAt: startTs,
          afterId: uuidBefore(ids[0]!),
          throughId: ids.at(-1)!,
        }
      : {
          lane,
          afterLastFailedAt: startTs,
          afterId: uuidBefore(ids[0]!),
          throughId: ids.at(-1)!,
        }
  return { backedOffIds, eligibleIds, startCursor }
}

describe('RSS dispatch lane backed-off host prefixes', () => {
  it.each([
    { lane: 5, label: 'healthy' },
    { lane: FAILING_DISPATCH_LANE, label: 'failing' },
  ] as const)(
    'advances cursor past a long backed-off prefix when rawBudget runs out and when the $label lane is exhausted',
    async ({ lane }) => {
      const asOf = new Date('2012-06-03T00:00:00.000Z')
      const { backedOffIds, eligibleIds, startCursor } = await seedBackedOffPrefix(lane, asOf, 8, 4)

      // Raw budget runs out inside the backed-off prefix: cursor lands on the last raw row read.
      const page1 = await getRssFeedsToFetch({ limit: 2, rawBudget: 5, asOf, cursor: startCursor })
      expect(page1.feeds).toEqual([])
      expect(page1.rawRowsRead).toBe(5)
      expect(page1.nextCursor?.lane).toBe(lane)
      expect(page1.nextCursor?.afterId).toBe(backedOffIds[4])

      // Next page crosses the rest of the backed-off run and fills limit within rawBudget.
      const page2 = await getRssFeedsToFetch({
        limit: 2,
        rawBudget: 5,
        asOf,
        cursor: page1.nextCursor,
      })
      expect(page2.feeds.map(row => row.id)).toEqual(eligibleIds.slice(0, 2))
      expect(page2.rawRowsRead).toBe(5)
      expect(page2.nextCursor?.lane).toBe(lane)
      expect(page2.nextCursor?.afterId).toBe(eligibleIds[1])

      // Final page reads fewer than rawBudget rows and advances to the next lane.
      const page3 = await getRssFeedsToFetch({
        limit: 2,
        rawBudget: 5,
        asOf,
        cursor: page2.nextCursor,
      })
      expect(page3.feeds.map(row => row.id)).toEqual(eligibleIds.slice(2))
      expect(page3.rawRowsRead).toBe(2)
      expect(page3.nextCursor).toEqual({
        lane: lane + 1,
        afterId: NIL_UUID,
        throughId: eligibleIds.at(-1)!,
      })
    },
  )

  it.each([
    { lane: 5, label: 'healthy' },
    { lane: FAILING_DISPATCH_LANE, label: 'failing' },
  ] as const)(
    'preserves undispatched eligible feeds behind a long backed-off prefix and advances when exhausted in $label lane',
    async ({ lane }) => {
      const asOf = new Date('2012-06-04T00:00:00.000Z')
      const { eligibleIds, startCursor } = await seedBackedOffPrefix(lane, asOf, 8, 2)

      // When the walk hits batch limit before exhausting rawBudget, cursor stops at the last dispatched feed.
      const capped = await getRssFeedsToFetch({
        limit: 1,
        rawBudget: 15,
        asOf,
        cursor: startCursor,
      })
      expect(capped.feeds.map(row => row.id)).toEqual([eligibleIds[0]])
      expect(capped.rawRowsRead).toBe(10)
      expect(capped.nextCursor?.lane).toBe(lane)
      expect(capped.nextCursor?.afterId).toBe(eligibleIds[0])

      // Continuing from that cursor dispatches the second eligible feed and exhausts the lane.
      const tail = await getRssFeedsToFetch({
        limit: 1,
        rawBudget: 15,
        asOf,
        cursor: capped.nextCursor,
      })
      expect(tail.feeds.map(row => row.id)).toEqual([eligibleIds[1]])
      expect(tail.rawRowsRead).toBe(1)
      expect(tail.nextCursor).toEqual({
        lane: lane + 1,
        afterId: NIL_UUID,
        throughId: eligibleIds.at(-1)!,
      })

      // When both eligible feeds fit in limit and the lane exhausts within rawBudget, advances immediately.
      const allInOne = await getRssFeedsToFetch({
        limit: 5,
        rawBudget: 15,
        asOf,
        cursor: startCursor,
      })
      expect(allInOne.feeds.map(row => row.id)).toEqual(eligibleIds)
      expect(allInOne.rawRowsRead).toBe(10)
      expect(allInOne.nextCursor).toEqual({
        lane: lane + 1,
        afterId: NIL_UUID,
        throughId: eligibleIds.at(-1)!,
      })
    },
  )

  it.each([
    { lane: 5, label: 'healthy' },
    { lane: FAILING_DISPATCH_LANE, label: 'failing' },
  ] as const)(
    'saves cursor at last consumed row rather than last read row when rows past batch limit are not consumed in $label lane',
    async ({ lane }) => {
      const asOf = new Date('2012-06-07T00:00:00.000Z')
      const feeds = await Promise.all(Array.from({ length: 6 }, () => insertTestRssFeedDirect({})))
      const ids = feeds.map(feed => feed.id).toSorted()
      onTestFinished(() => deleteRssFeedsByIds(ids))
      const baseMs = asOf.getTime() - 48 * 60 * 60_000
      const stamp = lane === 5 ? updateRssFeedTiming : updateRssFeedFailedTiming
      await Promise.all(ids.map((id, index) => stamp(id, new Date(baseMs + index * 1000))))

      // Layout: [backedOff0, eligible0, backedOff1, eligible1, eligible2, backedOff2]
      const [backedOff0, eligible0, backedOff1, eligible1, eligible2, backedOff2] = ids as [
        string,
        string,
        string,
        string,
        string,
        string,
      ]
      const backedOffRows = await Promise.all(
        [backedOff0, backedOff1, backedOff2].map(id => getRssFeedByIdToFetch(id, { ttl: 0 })),
      )
      await Promise.all(
        backedOffRows.map(row => openTestHostnameNetworkBackoff(row!.url_hostname_id)),
      )
      const startTs = new Date(baseMs - 1000).toISOString()
      const startCursor: RssFeedDispatchCursor =
        lane === 5
          ? {
              lane,
              afterLastSucceededAt: startTs,
              afterId: uuidBefore(ids[0]!),
              throughId: backedOff2,
            }
          : {
              lane,
              afterLastFailedAt: startTs,
              afterId: uuidBefore(ids[0]!),
              throughId: backedOff2,
            }

      // Full rawBudget read (4 rows) reads eligible1 past limit=1 without consuming it.
      // Cursor saves backedOff1 (last consumed, skipped as ineligible), not eligible1 (last read).
      const page1 = await getRssFeedsToFetch({ limit: 1, rawBudget: 4, asOf, cursor: startCursor })
      expect(page1.feeds.map(row => row.id)).toEqual([eligible0])
      expect(page1.rawRowsRead).toBe(4)
      expect(page1.nextCursor?.lane).toBe(lane)
      expect(page1.nextCursor?.afterId).toBe(backedOff1)

      // Full rawBudget read (3 rows) reads [eligible1, eligible2, backedOff2] past limit=1.
      // Cursor saves eligible1 (last consumed, dispatched), not backedOff2 (last read).
      const page2 = await getRssFeedsToFetch({
        limit: 1,
        rawBudget: 3,
        asOf,
        cursor: page1.nextCursor,
      })
      expect(page2.feeds.map(row => row.id)).toEqual([eligible1])
      expect(page2.rawRowsRead).toBe(3)
      expect(page2.nextCursor?.lane).toBe(lane)
      expect(page2.nextCursor?.afterId).toBe(eligible1)

      // Final short read consumes [eligible2, backedOff2] and advances to the next lane.
      const page3 = await getRssFeedsToFetch({
        limit: 1,
        rawBudget: 3,
        asOf,
        cursor: page2.nextCursor,
      })
      expect(page3.feeds.map(row => row.id)).toEqual([eligible2])
      expect(page3.rawRowsRead).toBe(2)
      expect(page3.nextCursor).toEqual({
        lane: lane + 1,
        afterId: NIL_UUID,
        throughId: backedOff2,
      })
    },
  )
})
