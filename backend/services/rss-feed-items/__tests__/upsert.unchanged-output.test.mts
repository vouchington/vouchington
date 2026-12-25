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

const MEDIA_FIELDS: Partial<CrawledRssFeedItem> = {
  enclosure_url: 'https://example.com/a.mp3',
  enclosure_type: 'audio/mpeg',
  enclosure_length: 1234,
  duration_seconds: 60,
  thumbnail_url: 'https://example.com/a.png',
}

const CHANGES: Array<[string, Partial<CrawledRssFeedItem>]> = [
  ['title', { title: 'New title' }],
  ['description', { description: 'A summary' }],
  ['categories', { categories: ['science'] }],
  ['link', { link: `https://example.com/moved-${randomUUID()}` }],
  ['ISO date', { isoDate: '2025-02-01T00:00:00.000Z' }],
  ['publication date', { pubDate: 'Sat, 01 Feb 2025 00:00:00 GMT' }],
  ['star rating', { 'media:starRating': { average: 4, count: 2 } }],
  ['media statistics', { 'media:statistics': { views: 2 } }],
  ['media type', { media_type: 'audio' }],
  ['enclosure URL', { enclosure_url: 'https://example.com/b.mp3' }],
  ['enclosure type', { enclosure_type: 'audio/mp4' }],
  ['enclosure length', { enclosure_length: 10 }],
  ['duration', { duration_seconds: 90 }],
  ['thumbnail', { thumbnail_url: 'https://example.com/b.png' }],
  ['chapters URL', { chapters_url: 'https://example.com/chapters.json' }],
  ['chapters type', { chapters_type: 'application/json+chapters' }],
  ['video id', { video_id: 'dQw4w9WgXcQ' }],
  ['video platform', { video_platform: 'youtube' }],
  ['player URL', { player_url: 'https://www.youtube.com/embed/dQw4w9WgXcQ' }],
]

async function crawlOnce(fields: Partial<CrawledRssFeedItem> = {}) {
  const feed = await insertTestRssFeedDirect({})
  const guid = randomUUID()
  const item: CrawledRssFeedItem = {
    guid,
    link: `https://example.com/unchanged-output-${guid}`,
    title: 'Stable title',
    isoDate: '2025-01-01T00:00:00.000Z',
    categories: ['news'],
    body_html: EAGER,
    ...fields,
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

  it.each(CHANGES)('writes a changed %s', async (_field, change) => {
    const { feedId, item, id } = await crawlOnce(MEDIA_FIELDS)
    // Once with the body as it was, so the source hash matches, and once with it rewritten.
    for (const body_html of [EAGER, LAZY]) {
      const recrawled = { ...item, ...change, body_html }
      await upsertRssFeedItems(feedId, [item])

      const written = await upsertRssFeedItems(feedId, [recrawled])

      expect(written.map(row => row.id)).toEqual([id])
      const { body_html: _html, ...expected } = recrawled
      expect((await getRssFeedItemById(id))!.data).toMatchObject(expected)
      expect(await getRssFeedItemSourceHash(id)).toEqual(rssFeedItemSourceHash(recrawled))
    }
  })

  it('writes a link that changed only in what its URL drops', async () => {
    const { feedId, item, id } = await crawlOnce()
    const link = `${item.link}?utm_source=other`

    const written = await upsertRssFeedItems(feedId, [{ ...item, link }])

    expect(written.map(row => row.id)).toEqual([id])
    expect((await getRssFeedItemById(id))!.data.link).toBe(link)
  })

  it('writes changed body text', async () => {
    const { feedId, item, id } = await crawlOnce()

    const written = await upsertRssFeedItems(feedId, [
      { ...item, body_html: LAZY.replace('Body text', 'New text') },
    ])

    expect(written.map(row => row.id)).toEqual([id])
    expect((await getRssFeedItemById(id))!.data.markdown).toContain('New text')
  })

  it.each(Object.keys(MEDIA_FIELDS))('writes the removal of %s', async field => {
    const { feedId, item, id } = await crawlOnce(MEDIA_FIELDS)

    const written = await upsertRssFeedItems(feedId, [{ ...item, [field]: undefined }])

    expect(written.map(row => row.id)).toEqual([id])
    expect((await getRssFeedItemById(id))!.data).not.toHaveProperty(field)
  })

  it.each<[string, Partial<CrawledRssFeedItem>]>([
    ['set', MEDIA_FIELDS],
    ['absent', {}],
  ])('skips an unchanged item with media fields %s', async (_case, fields) => {
    const { feedId, item } = await crawlOnce(fields)

    expect(await upsertRssFeedItems(feedId, [item])).toEqual([])
    expect(await upsertRssFeedItems(feedId, [{ ...item, body_html: LAZY }])).toEqual([])
    expect(await upsertRssFeedItems(feedId, [{ ...item, body_html: LAZY }])).toEqual([])
  })

  it('writes an item whose saved hash is that of another crawled item', async () => {
    const { feedId, item, id } = await crawlOnce()
    const { body_html: _html, ...withoutBody } = item
    const other = { ...item, guid: randomUUID() }

    const written = await upsertRssFeedItems(feedId, [withoutBody, other])

    expect(written.map(row => row.id)).toContain(id)
    expect((await getRssFeedItemById(id))!.data.markdown).toBeUndefined()
  })
})
