import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  insertTestReferralProgram,
  createTestUrlWithHostname,
} from '@voucha/test-helpers'
import { insertTestReferralCrawlPlanLinks } from '@voucha/test-helpers/entities/unfurl-dispatch-plans'
import {
  deleteTestRobotsTxtCache,
  setTestRobotsTxtCache,
} from '@voucha/test-helpers/entities/dispatch'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { failOwnedBulkAdmission } from '@voucha/test-helpers/referral-dispatch-failures'
import { backgroundCpu as crawlReferralLinksQueue } from '@queues/background-cpu/queues'
import type { ReferralCrawlDispatchData } from '@queues/crawl-referral-links/types'
import { getUrlById } from '@services/urls/get'
import { dispatchReferralLinkCrawls } from './dispatch.mts'

const robotsLookups = vi.hoisted(() => ({ observe: undefined as (() => void) | undefined }))

// An uncached robots.txt lookup validates its URL before the request; refusing it there keeps
// the test off the network, and the crawler then treats the host as disallowing everything.
vi.mock<typeof import('ssrf-guard/node')>(import('ssrf-guard/node'), async original => {
  const guard = await original()
  return {
    ...guard,
    validateUrl: async url => {
      robotsLookups.observe?.()
      throw new guard.UnsafeUrlError(String(url), 'refused by test')
    },
  }
})

describe('referral crawl dispatch pages', () => {
  const hostnames: string[] = []
  // Never-crawled links tie at -infinity; the others share one microsecond-precision timestamp.
  // Page boundaries fall inside both ties and between them.
  let ids: string[]
  let urlId: string
  let urlLinkIds: string[]
  // Kept apart: these hosts have no cached robots.txt, so their lookup really runs.
  let uncachedIds: string[]

  async function createUrl({ cacheRobots = true } = {}) {
    const id = await createTestUrlWithHostname()
    const url = await getUrlById(id)
    if (!url) throw new Error('Expected owned URL')
    hostnames.push(url.hostname.hostname)
    if (cacheRobots) await setTestRobotsTxtCache(url.hostname.hostname, 'User-agent: *\nAllow: /')
    return id
  }

  beforeAll(async () => {
    const owner = await createTestUser()
    const referralProgramId = await insertTestReferralProgram({ createdById: owner.id })
    const insert = async (lastSuccessAt: string | null) =>
      insertTestReferralCrawlPlanLinks({
        userId: owner.id,
        referralProgramId,
        urlIds: await Promise.all([createUrl(), createUrl(), createUrl()]),
        lastSuccessAt,
      })
    // Insert the later key first, so its ids sort before the earlier key's ids.
    const crawled = await insert('2020-01-01T00:00:00.000001Z')
    ids = [...(await insert(null)), ...crawled]

    uncachedIds = await insertTestReferralCrawlPlanLinks({
      userId: owner.id,
      referralProgramId,
      urlIds: await Promise.all(Array.from({ length: 6 }, () => createUrl({ cacheRobots: false }))),
      lastSuccessAt: null,
    })

    urlId = await createUrl()
    const users = await Promise.all([createTestUser(), createTestUser(), createTestUser()])
    urlLinkIds = (
      await Promise.all(
        users.map(user =>
          insertTestReferralCrawlPlanLinks({
            userId: user.id,
            referralProgramId,
            urlIds: [urlId],
            lastSuccessAt: null,
          }),
        ),
      )
    )
      .flat()
      .toSorted()
  })

  afterAll(async () => {
    await deleteTestRobotsTxtCache(...hostnames)
    await crawlReferralLinksQueue.close()
  })

  async function dispatch(
    options: {
      data?: ReferralCrawlDispatchData
      maxRows?: number
      onEnqueue?: () => void
      onSave?: () => void
    } = {},
  ) {
    // Each hostname is enqueued in its own call, in row order.
    const enqueued: string[] = []
    const saved: ReferralCrawlDispatchData[] = []
    const addBulk = crawlReferralLinksQueue.addBulk
    const spy = vi.spyOn(crawlReferralLinksQueue, 'addBulk').mockImplementation(((
      ...args: Parameters<typeof addBulk>
    ) => {
      options.onEnqueue?.()
      enqueued.push(...args[0].map(job => (job.data as { linkId: string }).linkId))
      return Reflect.apply(addBulk, crawlReferralLinksQueue, args)
    }) as typeof addBulk)
    try {
      const result = await dispatchReferralLinkCrawls({
        ...(options.data ?? { referralLinkIds: ids }),
        limits: { batchSize: 2, maxRows: options.maxRows ?? 100 },
        saveProgress: async next => {
          options.onSave?.()
          saved.push(next)
        },
      })
      return { result, enqueued, saved }
    } finally {
      spy.mockRestore()
    }
  }

  it('holds no connection during robots lookups, enqueues or progress saves', async () => {
    await withTrackedPostgresCheckouts(async checkouts => {
      const heldAtLookup: number[] = []
      const heldAtEnqueue: number[] = []
      const heldAtSave: number[] = []
      robotsLookups.observe = () => heldAtLookup.push(checkouts.held())
      try {
        await dispatch({
          data: { referralLinkIds: uncachedIds },
          onEnqueue: () => heldAtEnqueue.push(checkouts.held()),
          onSave: () => heldAtSave.push(checkouts.held()),
        })
      } finally {
        robotsLookups.observe = undefined
      }
      expect(heldAtLookup).toEqual([0, 0, 0, 0, 0, 0])
      expect(heldAtEnqueue).toEqual([0, 0, 0, 0, 0, 0])
      // The sweep marker, then one save per batch.
      expect(heldAtSave).toEqual([0, 0, 0, 0])
      expect(checkouts.total()).toBeGreaterThan(0)
    })
  })

  it('reads every link once, in due order, across page boundaries', async () => {
    const { result, enqueued, saved } = await dispatch()
    expect(result).toEqual({ count: 6, hasMore: false })
    expect(enqueued).toEqual(ids)
    expect(saved.map(data => data.cursor?.afterWork?.id)).toEqual([
      undefined,
      ids[1],
      ids[3],
      ids[5],
    ])
  })

  it.each([
    { maxRows: 3, hasMore: true },
    { maxRows: 4, hasMore: true },
    { maxRows: 6, hasMore: false },
  ])('stops at $maxRows rows with hasMore $hasMore and resumes', async ({ maxRows, hasMore }) => {
    const first = await dispatch({ maxRows })
    expect(first.result).toMatchObject({ count: maxRows, hasMore })
    expect(first.result.cursor?.afterWork?.id).toBe(hasMore ? ids[maxRows - 1] : undefined)
    expect(first.enqueued).toEqual(ids.slice(0, maxRows))
    const rest = await dispatch({ data: first.saved.at(-1)! })
    expect(rest.result).toEqual({ count: 6 - maxRows, hasMore: false })
    expect(rest.enqueued).toEqual(ids.slice(maxRows))
  })

  it('pages a URL-scoped sweep by link id', async () => {
    const { result, enqueued, saved } = await dispatch({ data: { urlId } })
    expect(result).toEqual({ count: 3, hasMore: false })
    expect(enqueued).toEqual(urlLinkIds)
    expect(saved.map(data => data.cursor?.afterId)).toEqual([
      undefined,
      urlLinkIds[1],
      urlLinkIds[2],
    ])
  })

  it('does not move progress past a batch whose enqueue failed', async () => {
    const failure = new Error('sentinel crawl enqueue failure')
    const saved: ReferralCrawlDispatchData[] = []
    const admission = failOwnedBulkAdmission(ids[2]!, failure)
    try {
      await expect(
        dispatchReferralLinkCrawls({
          referralLinkIds: ids,
          limits: { batchSize: 2, maxRows: 100 },
          saveProgress: async next => {
            saved.push(next)
          },
        }),
      ).rejects.toBe(failure)
    } finally {
      admission.restore()
    }
    expect(saved.map(data => data.cursor?.afterWork?.id)).toEqual([undefined, ids[1]])
    const retried = await dispatch({ data: saved.at(-1)! })
    expect(retried.enqueued).toEqual(ids.slice(2))
  })
})
