import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createTestUserDirect,
  insertTestReferralProgram,
  createTestUrlWithHostname,
} from '@voucha/test-helpers'
import { insertTestUnfurlDispatchPlanLinks } from '@voucha/test-helpers/entities/unfurl-dispatch-plans'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { backgroundCpu as unfurlReferralLinksQueue } from '@queues/background-cpu/queues'
import type { UnfurlDispatchCursor } from '@queues/unfurl-referral-links/types'
import { dispatchUnfurlReferralLinks } from './dispatch.mts'

type BulkJobs = Parameters<typeof unfurlReferralLinksQueue.addBulk>[0]

const parentIds = (jobs: BulkJobs) =>
  jobs.map(job => (job.data as { parentLinkId: string }).parentLinkId)

describe('referral unfurl dispatch pages', () => {
  // Two timestamps one microsecond apart, each shared by several links, so page boundaries fall
  // both inside a tie (broken by id) and between keys a millisecond cursor could not separate.
  const earlier = '2024-03-01T00:00:00.000001Z'
  const later = '2024-03-01T00:00:00.000002Z'
  const sweepStartedAt = '2024-03-02T00:00:00.000Z'
  let ids: string[]

  beforeAll(async () => {
    const user = await createTestUserDirect()
    const referralProgramId = await insertTestReferralProgram({ createdById: user!.id })
    const insert = async (requestedAt: string) =>
      insertTestUnfurlDispatchPlanLinks({
        userId: user!.id,
        referralProgramId,
        urlIds: await Promise.all(Array.from({ length: 3 }, () => createTestUrlWithHostname())),
        requestedAt,
      })
    // Insert the later key first, so its ids sort before the earlier key's ids.
    const laterIds = await insert(later)
    ids = [...(await insert(earlier)), ...laterIds]
  })

  afterAll(() => unfurlReferralLinksQueue.close())

  async function dispatch(
    options: {
      cursor?: UnfurlDispatchCursor
      maxRows?: number
      beforeAdd?: (jobs: BulkJobs) => void
    } = {},
  ) {
    const enqueued: string[][] = []
    const saved: UnfurlDispatchCursor[] = []
    const addBulk = unfurlReferralLinksQueue.addBulk
    const spy = vi.spyOn(unfurlReferralLinksQueue, 'addBulk').mockImplementation(((
      ...args: Parameters<typeof addBulk>
    ) => {
      options.beforeAdd?.(args[0])
      enqueued.push(parentIds(args[0]))
      return Reflect.apply(addBulk, unfurlReferralLinksQueue, args)
    }) as typeof addBulk)
    try {
      const result = await dispatchUnfurlReferralLinks(
        options.cursor ?? { sweepStartedAt },
        async cursor => {
          saved.push(cursor)
        },
        { referralLinkIds: ids, limits: { batchSize: 2, maxRows: options.maxRows ?? 100 } },
      )
      return { result, enqueued, saved }
    } finally {
      spy.mockRestore()
    }
  }

  it('holds no connection while it enqueues or saves progress', async () => {
    await withTrackedPostgresCheckouts(async checkouts => {
      const heldAtEnqueue: number[] = []
      const heldAtSave: number[] = []
      const addBulk = unfurlReferralLinksQueue.addBulk
      const spy = vi.spyOn(unfurlReferralLinksQueue, 'addBulk').mockImplementation(((
        ...args: Parameters<typeof addBulk>
      ) => {
        heldAtEnqueue.push(checkouts.held())
        return Reflect.apply(addBulk, unfurlReferralLinksQueue, args)
      }) as typeof addBulk)
      try {
        await dispatchUnfurlReferralLinks(
          { sweepStartedAt },
          async () => {
            heldAtSave.push(checkouts.held())
          },
          { referralLinkIds: ids, limits: { batchSize: 2, maxRows: 100 } },
        )
      } finally {
        spy.mockRestore()
      }
      expect(heldAtEnqueue).toEqual([0, 0, 0])
      // The sweep marker, then one save per batch.
      expect(heldAtSave).toEqual([0, 0, 0, 0])
      expect(checkouts.total()).toBeGreaterThan(0)
    })
  })

  it('reads every link once, in key order, across page boundaries', async () => {
    const { result, enqueued, saved } = await dispatch()
    expect(result).toEqual({ count: 6, hasMore: false })
    expect(enqueued).toEqual([ids.slice(0, 2), ids.slice(2, 4), ids.slice(4)])
    expect(saved.map(cursor => cursor.after?.id)).toEqual([undefined, ids[1], ids[3], ids[5]])
  })

  it.each([
    { maxRows: 3, hasMore: true },
    { maxRows: 4, hasMore: true },
    { maxRows: 6, hasMore: false },
  ])('stops at $maxRows rows with hasMore $hasMore and resumes', async ({ maxRows, hasMore }) => {
    const first = await dispatch({ maxRows })
    expect(first.result).toEqual({ count: maxRows, hasMore })
    expect(first.enqueued.flat()).toEqual(ids.slice(0, maxRows))
    const rest = await dispatch({ cursor: first.saved.at(-1)! })
    expect(rest.result).toEqual({ count: 6 - maxRows, hasMore: false })
    expect(rest.enqueued.flat()).toEqual(ids.slice(maxRows))
  })

  it('does not move progress past a batch whose enqueue failed', async () => {
    const failure = new Error('sentinel unfurl enqueue failure')
    const saved: UnfurlDispatchCursor[] = []
    const addBulk = unfurlReferralLinksQueue.addBulk
    const spy = vi.spyOn(unfurlReferralLinksQueue, 'addBulk').mockImplementation(((
      ...args: Parameters<typeof addBulk>
    ) => {
      if (parentIds(args[0]).includes(ids[2]!)) throw failure
      return Reflect.apply(addBulk, unfurlReferralLinksQueue, args)
    }) as typeof addBulk)
    try {
      await expect(
        dispatchUnfurlReferralLinks(
          { sweepStartedAt },
          async cursor => {
            saved.push(cursor)
          },
          { referralLinkIds: ids, limits: { batchSize: 2, maxRows: 100 } },
        ),
      ).rejects.toBe(failure)
    } finally {
      spy.mockRestore()
    }
    expect(saved.map(cursor => cursor.after?.id)).toEqual([undefined, ids[1]])
    const retried = await dispatch({ cursor: saved.at(-1)! })
    expect(retried.enqueued.flat()).toEqual(ids.slice(2))
  })
})
