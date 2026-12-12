import { describe, expect, it } from 'vitest'
import {
  executeRssFeedItemSourceInsertForTest,
  getRssFeedItemSourcePublicationForTest,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { v7 as uuidv7 } from 'uuid'
import { upsertRssFeedItems } from './upsert.mts'
import { buildRssFeedItemSourcesQuery } from './upsert-sources.mts'

describe('buildRssFeedItemSourcesQuery', () => {
  it('keeps a missing UUIDv7 item in the insert so the source foreign key rejects it', async () => {
    const feed = await insertTestRssFeedDirect({})

    await expect(
      executeRssFeedItemSourceInsertForTest(
        buildRssFeedItemSourcesQuery(feed.id, [{ id: uuidv7() }]),
      ),
    ).rejects.toThrow('violates foreign key constraint')
  })

  it('captures this feed payload date instead of the shared item publication date', async () => {
    const hostname = `source-payload-${crypto.randomUUID()}.example.com`
    const itemFeed = await insertTestRssFeedDirect({
      rssFeedUrl: `https://${hostname}/item.xml`,
      topicHostname: `item-${hostname}`,
    })
    const sourceFeed = await insertTestRssFeedDirect({
      rssFeedUrl: `https://${hostname}/source.xml`,
      topicHostname: `source-${hostname}`,
    })
    const itemDate = '2025-01-02T03:04:05.000Z'
    const sourceDate = '2020-01-02T03:04:05.000Z'
    const [item] = await upsertRssFeedItems(itemFeed.id, [
      {
        guid: `source-payload-${crypto.randomUUID()}`,
        isoDate: itemDate,
        link: `https://${hostname}/item`,
        title: 'Shared item with a later global publication date',
      },
    ])

    await executeRssFeedItemSourceInsertForTest(
      buildRssFeedItemSourcesQuery(sourceFeed.id, [{ id: item.id, isoDate: sourceDate }]),
    )

    const source = await getRssFeedItemSourcePublicationForTest(sourceFeed.id, item.id)
    expect(source.item_published_at).toEqual(new Date(itemDate))
    expect(source.source_published_at).toEqual(new Date(sourceDate))
  })

  it('rejects an empty source input', () => {
    expect(() => buildRssFeedItemSourcesQuery('feed-id', [])).toThrow(
      'requires at least one RSS feed item ID',
    )
  })
})

describe('RSS feed item source publications', () => {
  it('captures the UUID-clamped publication time for a future publisher date', async () => {
    const feed = await insertTestRssFeedDirect({})
    const suffix = crypto.randomUUID()
    const [item] = await upsertRssFeedItems(feed.id, [
      {
        guid: suffix,
        isoDate: '2099-01-01T00:00:00.000Z',
        link: `https://example.com/rss-source-future-${suffix}`,
        title: 'Future-dated RSS item',
      },
    ])

    const source = await getRssFeedItemSourcePublicationForTest(feed.id, item.id)

    expect(source.source_published_at).toEqual(source.uuid_published_at)
    expect(source.item_published_at).toEqual(source.uuid_published_at)
  })

  it('keeps an older publisher date and never bumps an existing association', async () => {
    const feed = await insertTestRssFeedDirect({})
    const suffix = crypto.randomUUID()
    const item = {
      guid: suffix,
      isoDate: '2020-01-02T03:04:05.000Z',
      link: `https://example.com/rss-source-immutable-${suffix}`,
      title: 'Original RSS item',
    }
    const [created] = await upsertRssFeedItems(feed.id, [item])

    expect(
      (await getRssFeedItemSourcePublicationForTest(feed.id, created.id)).source_published_at,
    ).toEqual(new Date(item.isoDate))

    await upsertRssFeedItems(feed.id, [
      { ...item, isoDate: '2025-01-02T03:04:05.000Z', title: 'Revised RSS item' },
    ])
    const source = await getRssFeedItemSourcePublicationForTest(feed.id, created.id)

    expect(source.item_published_at).toEqual(new Date('2025-01-02T03:04:05.000Z'))
    expect(source.source_published_at).toEqual(new Date(item.isoDate))
  })

  it('copies the database publication timestamp without truncating microseconds', async () => {
    const feed = await insertTestRssFeedDirect({})
    const suffix = crypto.randomUUID()
    const [item] = await upsertRssFeedItems(feed.id, [
      {
        guid: suffix,
        isoDate: '2020-01-02T03:04:05.123456Z',
        link: `https://example.com/rss-source-precision-${suffix}`,
        title: 'Microsecond RSS item',
      },
    ])

    const source = await getRssFeedItemSourcePublicationForTest(feed.id, item.id)

    expect(source.item_published_at_text).toBe('2020-01-02T03:04:05.123456Z')
    expect(source.source_published_at_text).toBe(source.item_published_at_text)
  })
})
