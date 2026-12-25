import { it, expect, describe } from 'vitest'

import { buildBoundedRssFeedItemsFromFeed } from './clean.mts'

import type { ParsedFeed } from './types.mts'

function buildItems(feed: ParsedFeed, feedUrl?: string) {
  return buildBoundedRssFeedItemsFromFeed(feed, feedUrl, {
    maxItems: Number.POSITIVE_INFINITY,
  }).items
}

describe('buildItems', () => {
  it('sets pubDate and isoDate independently from dc.date', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/both-dates',
          guid: 'both-1',
          title: 'Both Dates Item',
          pubDate: 'Mon, 01 Jan 2024 00:00:00 GMT',
          dc: { date: '2023-12-15T00:00:00Z' },
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBe('Mon, 01 Jan 2024 00:00:00 GMT')
    expect(result[0].isoDate).toBe('2023-12-15T00:00:00Z')
  })

  it('sets isoDate to undefined when no date fields present', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/no-date',
          guid: 'no-date-1',
          title: 'No Date Item',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].isoDate).toBeUndefined()
  })

  it('strips literal "null" from pubDate', () => {
    const feed: ParsedFeed = {
      items: [{ link: 'https://example.com/null-pd', guid: 'null-pd-1', pubDate: 'null' }],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBeUndefined()
  })

  it('strips literal "null" from isoDate', () => {
    const feed: ParsedFeed = {
      items: [{ link: 'https://example.com/null-id', guid: 'null-id-1', isoDate: 'null' }],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].isoDate).toBeUndefined()
  })

  it('strips "NULL", " null " case/whitespace variants from date fields', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/null-var',
          guid: 'null-var-1',
          pubDate: 'NULL',
          isoDate: ' null ',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBeUndefined()
    expect(result[0].isoDate).toBeUndefined()
  })

  it('strips pre-1970 sentinel date fields', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/year-one',
          guid: 'year-one-1',
          pubDate: 'Mon, 01 Jan 0001 00:00:00 +0000',
          isoDate: '0001-01-01T00:00:00Z',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBeUndefined()
    expect(result[0].isoDate).toBeUndefined()
  })

  it('strips invalid date fields', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/bad-date',
          guid: 'bad-date-1',
          pubDate: 'not a date',
          isoDate: 'Infinity',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBeUndefined()
    expect(result[0].isoDate).toBeUndefined()
  })

  it('preserves RFC dates with two-digit years and numeric timezones', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/two-digit-year',
          guid: 'two-digit-year-1',
          pubDate: 'Sun, 06 Nov 94 08:49:37 +0000',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBe('Sun, 06 Nov 94 08:49:37 +0000')
  })

  it('preserves valid date strings after null-stripping guard', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/valid-dates',
          guid: 'valid-d-1',
          pubDate: 'Mon, 01 Jan 2024 00:00:00 GMT',
          isoDate: '2024-01-01T00:00:00Z',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].pubDate).toBe('Mon, 01 Jan 2024 00:00:00 GMT')
    expect(result[0].isoDate).toBe('2024-01-01T00:00:00Z')
  })

  it('copies JSON Feed content_html and content_text onto shared content fields', () => {
    const feed: ParsedFeed = {
      items: [
        {
          url: 'https://example.com/json-body',
          id: 'json-body-1',
          title: 'JSON body',
          content_html: '<p>HTML body</p>',
          content_text: 'Plain body',
          summary: 'Short summary',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].body_html).toBe('<p>HTML body</p>')
    expect(result[0].description).toBe('Short summary')
  })

  it('uses JSON Feed content_text when content_html is blank', () => {
    const feed: ParsedFeed = {
      items: [
        {
          url: 'https://example.com/json-text',
          id: 'json-text-1',
          content_html: '   ',
          content_text: 'Plain <only>\nSecond line',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].body_html).toBe('Plain &lt;only&gt;<br>Second line')
    expect(result[0].description).toBe('Plain <only> Second line')
  })

  it('keeps RSS content and description ahead of JSON Feed body fields', () => {
    const feed: ParsedFeed = {
      items: [
        {
          link: 'https://example.com/rss-desc',
          guid: 'rss-desc-1',
          content: '<p>RSS content</p>',
          description: 'RSS description',
          content_html: '<p>JSON html</p>',
          content_text: 'JSON text',
        },
      ],
    }
    const result = buildItems(feed)
    expect(result).toHaveLength(1)
    expect(result[0].body_html).toBe('<p>RSS content</p>')
    expect(result[0].description).toBe('RSS description')
  })
})
