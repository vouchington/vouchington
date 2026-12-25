import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { backgroundCpu } from '@queues/background-cpu/queues'
import { insertTestRssFeedDirect } from '@voucha/test-helpers'
import { observeAddedJobs, rssFeedItemLanguageJobFor } from '@voucha/test-helpers/added-jobs'
import { getRssFeedItemSourceHash } from '@voucha/test-helpers/entities/rss-feed-item-storage'
import { rssFeedItemSourceHash } from '../content-markdown.mts'
import { getRssFeedItemById } from '../get.mts'
import type { CrawledRssFeedItem } from '../types.mts'
import { upsertRssFeedItems } from '../upsert.mts'

const EAGER = '<p>Body text</p><img src="https://example.com/a.png" alt="">'
const LAZY = '<p>Body text</p><img loading="lazy" src="https://example.com/a.png" alt="">'

async function crawlOnce() {
  const feed = await insertTestRssFeedDirect({})
  const guid = randomUUID()
  const item: CrawledRssFeedItem = {
    guid,
    link: `https://example.com/unchanged-output-${guid}`,
    title: 'Stable title',
    isoDate: '2025-01-01T00:00:00.000Z',
    categories: ['news'],
    body_html: EAGER,
  }
  const [created] = await upsertRssFeedItems(feed.id, [item])
  return { feedId: feed.id, item, id: created!.id }
}

const searchLanguageJobs = (id: string) =>
  backgroundCpu.searchJobs({ name: 'content-analysis.rss_feed_item', data: { id } })

describe('upsertRssFeedItems when only discarded HTML changed', () => {
  it('saves the new source hash and queues nothing', async () => {
    const added = observeAddedJobs(backgroundCpu)
    const { feedId, item, id } = await crawlOnce()
    const stored = await getRssFeedItemById(id)
    // Creation queues language detection without waiting, so wait for it before clearing.
    await added.waitFor(rssFeedItemLanguageJobFor(id))
    added.close()
    await Promise.all((await searchLanguageJobs(id)).map(job => job.remove()))
    const recrawled = { ...item, body_html: LAZY }

    expect(await upsertRssFeedItems(feedId, [recrawled])).toEqual([])

    expect(await getRssFeedItemSourceHash(id)).toEqual(rssFeedItemSourceHash(recrawled))
    expect((await getRssFeedItemById(id))!.data).toEqual(stored!.data)
    expect(await searchLanguageJobs(id)).toEqual([])
  })

  it.each<[string, Partial<CrawledRssFeedItem>]>([
    ['title', { title: 'New title' }],
    ['date', { isoDate: '2025-02-01T00:00:00.000Z' }],
    ['link', { link: `https://example.com/moved-${randomUUID()}` }],
    ['categories', { categories: ['science'] }],
    ['description', { description: 'A summary' }],
    ['enclosure', { enclosure_url: 'https://example.com/a.mp3', enclosure_type: 'audio/mpeg' }],
    ['enclosure length', { enclosure_length: 10 }],
    ['duration', { duration_seconds: 60 }],
    ['thumbnail', { thumbnail_url: 'https://example.com/b.png' }],
    ['media statistics', { 'media:statistics': { views: 2 } }],
    ['text', { body_html: LAZY.replace('Body text', 'New text') }],
  ])('writes a changed %s', async (_field, change) => {
    const { feedId, item, id } = await crawlOnce()
    const recrawled = { ...item, body_html: LAZY, ...change }

    const written = await upsertRssFeedItems(feedId, [recrawled])

    expect(written.map(row => row.id)).toEqual([id])
    const saved = await getRssFeedItemById(id)
    const { body_html: _html, ...expected } = recrawled
    expect(saved!.data).toMatchObject(expected)
    expect(await getRssFeedItemSourceHash(id)).toEqual(rssFeedItemSourceHash(recrawled))
  })
})
