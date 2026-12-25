import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { insertTestUrl, insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import { hackerNewsQueue } from '@queues/hacker-news/queues'
import {
  ageHackerNewsLookupsForTest,
  deleteHackerNewsTotalsForTest,
  insertHackerNewsReferencesForTest,
} from '@voucha/test-helpers/hacker-news-references'
import { getHackerNewsWorkLimit } from './hacker-news-work-limits.mts'
import * as admission from './hacker-news-lookup-enqueue.mts'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import {
  getHackerNewsLookupTargets,
  getHackerNewsRefreshDelay,
  isHackerNewsLookupDue,
} from './hacker-news-lookup-state.mts'
import { replaceHackerNewsReferences } from './hacker-news-references-write.mts'
import {
  getRssFeedItemHackerNewsDetails,
  getRssFeedItemHackerNewsSummaries,
} from './hacker-news-sidecars.mts'

// Exercise canonical-root admission through the real URL store and queue boundary.
describe('Hacker News lookup state', () => {
  it('queues only the due zero-hit URL on cold and warm RSS detail reads', async () => {
    const due = await insertTestUrlDirect(null, `https://example.com/${randomUUID()}`)
    const recent = await insertTestUrlDirect(null, `https://example.com/${randomUUID()}`)
    if (!due || !recent) throw new Error('Expected URL fixtures')
    const items = [due, recent].map(({ id }) => ({ id: randomUUID(), url: { id } }))
    onTestFinished(() => deleteHackerNewsTotalsForTest([due.id, recent.id]))
    await Promise.all(
      [due, recent].map(({ id }) =>
        insertHackerNewsReferencesForTest({
          url_id: id,
          story_count: 0,
          comment_count: 0,
        }),
      ),
    )
    const refreshMs = getHackerNewsWorkLimit('recent_refresh_hours') * 3_600_000
    await ageHackerNewsLookupsForTest([due.id], new Date(Date.now() - refreshMs - 60_000))
    const getJob = (id: string) => hackerNewsQueue.getJob(`hacker-news__${id}`)
    onTestFinished(async () => {
      await (await getJob(due.id))?.remove()
      await (await getJob(recent.id))?.remove()
    })

    using enqueue = vi.spyOn(admission, 'enqueueMissingHackerNewsLookups')
    const checkDetail = async () => {
      enqueue.mockClear()
      await getRssFeedItemHackerNewsDetails(items)
      // Admission runs outside the detail response. Join it before inspecting the queue.
      expect(enqueue).toHaveBeenCalledOnce()
      await enqueue.mock.results[0]!.value
      const job = await getJob(due.id)
      expect(job?.data).toEqual({ urlId: due.id })
      expect(await getJob(recent.id)).toBeFalsy()
      await job?.remove()
    }
    const cold = await settleCacheFills(() =>
      observeTestPostgresQueryPools('/* getHackerNewsState */', checkDetail),
    )
    expect(cold.pools).toEqual(['write'])
    const warm = await observeTestPostgresQueryPools('/* getHackerNewsState */', checkDetail)
    expect(warm.pools).toEqual([])
  })

  it('fills missing detail state from the primary', async () => {
    const row = await insertTestUrlDirect(
      null,
      `https://detail-${randomUUID()}.example.com/article`,
    )
    if (!row) throw new Error('Expected a URL fixture')
    const jobId = `hacker-news__${row.id}`
    onTestFinished(async () => {
      await (await hackerNewsQueue.getJob(jobId))?.remove()
    })

    const observation = await observeTestPostgresQueryPools('/* getHackerNewsState */', () =>
      admission.enqueueMissingHackerNewsLookups([row.id]),
    )

    expect(observation.pools).toEqual(['write'])
    expect((await hackerNewsQueue.getJob(jobId))?.data).toEqual({ urlId: row.id })
  })

  it('deduplicates aliases at their terminal, admits it once, and skips a completed zero-hit lookup', async () => {
    const suffix = randomUUID()
    const canonical = await insertTestUrlDirect(null, `https://example.com/${suffix}/canonical`)
    if (!canonical) throw new Error('Expected a canonical URL fixture')
    const middle = await insertTestUrl({
      url: `https://example.com/${suffix}/middle`,
      hostnameId: canonical.hostname.id,
      canonicalUrlId: canonical.id,
    })
    const alias = await insertTestUrl({
      url: `https://example.com/${suffix}/alias`,
      hostnameId: canonical.hostname.id,
      canonicalUrlId: canonical.id,
    })
    const urls = [alias, middle, canonical.id, alias]
    expect((await getHackerNewsLookupTargets(urls)).map(target => target.id)).toEqual([
      canonical.id,
    ])
    await admission.enqueueMissingHackerNewsLookups(urls)
    const job = await hackerNewsQueue.getJob(`hacker-news__${canonical.id}`)
    expect(job?.data).toEqual({ urlId: canonical.id })
    expect(await hackerNewsQueue.getJob(`hacker-news__${alias}`)).toBeFalsy()
    await job?.remove()
    await replaceHackerNewsReferences([
      { urlId: canonical.id, stories: [], comments: [], storyCount: 0, commentCount: 0 },
    ])
    await admission.enqueueMissingHackerNewsLookups(urls)
    expect(await hackerNewsQueue.getJob(`hacker-news__${canonical.id}`)).toBeFalsy()
  })

  it('does not enqueue from list summaries and never admits bare-domain lookups', async () => {
    const id = randomUUID()
    const row = await insertTestUrlDirect(null, `https://example.com/${id}`)
    const bare = await insertTestUrlDirect(null, `https://${id}.example.com/`)
    if (!row || !bare) throw new Error('Expected URL fixtures')
    await getRssFeedItemHackerNewsSummaries([{ id, url: { id: row.id } }])
    expect(await hackerNewsQueue.getJob(`hacker-news__${row.id}`)).toBeFalsy()
    await admission.enqueueMissingHackerNewsLookups([bare.id])
    expect(await hackerNewsQueue.getJob(`hacker-news__${bare.id}`)).toBeFalsy()
  })

  it('uses slower refreshes as URLs age and ends automatic refresh after retention', () => {
    const now = Date.parse('2026-11-01T00:00:00Z')
    const target = {
      id: 'url',
      url: 'https://example.com/article',
      created_at: new Date(now),
      looked_up_at: new Date(now - 24 * 3_600_000),
    }
    const daily = getHackerNewsRefreshDelay(target, now)
    const week = getHackerNewsRefreshDelay(
      { ...target, created_at: new Date(now - 10 * 86_400_000) },
      now,
    )
    const month = getHackerNewsRefreshDelay(
      { ...target, created_at: new Date(now - 40 * 86_400_000) },
      now,
    )
    expect(daily).toBeLessThan(week!)
    expect(week).toBeLessThan(month!)
    expect(isHackerNewsLookupDue(target, now)).toBe(true)
    expect(
      isHackerNewsLookupDue({ ...target, created_at: new Date(now - 10 * 86_400_000) }, now),
    ).toBe(false)
    expect(
      getHackerNewsRefreshDelay({ ...target, created_at: new Date(now - 181 * 86_400_000) }, now),
    ).toBeNull()
  })
})
