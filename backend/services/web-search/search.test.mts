import { describe, it, expect } from 'vitest'
import { randomBytes, randomUUID } from 'node:crypto'
import { searchWeb } from './search.mts'
import {
  insertTestUrlHostname,
  insertTestUrl,
  insertTestCrawl,
  insertTestCrawlChunksBulk,
} from '@voucha/test-helpers'

function sha256hex(): string {
  return randomBytes(32).toString('hex')
}

describe('searchWeb', () => {
  it('returns content match with snippet containing sentinel markers', async () => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-${randomUUID()}.com`,
      is_crawlable: true,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-${randomUUID()}.com/${token}`,
      hostnameId,
    })
    const { id: crawlId } = await insertTestCrawl({
      urlId,
      statusCode: 200,
      markdown: `The sentinel token ${token} appears in this crawled content for FTS testing`,
    })
    await insertTestCrawlChunksBulk([
      {
        urlId,
        crawlId,
        orderIndex: 0,
        markdown: `The sentinel token ${token} appears in this crawled content for FTS testing`,
        contentSha256: sha256hex(),
      },
    ])

    const result = await searchWeb({ query: token, limit: 10 })

    const match = result.results.find(r => r.url.id === urlId)
    expect(match!.match_type).toBe('content')
    expect(match!.snippet).toContain('⟦MARK⟧')
  })

  it('shows the text of the page in a snippet, without its Markdown marks', async () => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-markdown-${randomUUID()}.com`,
      is_crawlable: true,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-markdown-${randomUUID()}.com/page`,
      hostnameId,
    })
    const markdown = [
      '## Grocery cards',
      `The **${token}** card pays [3% back](https://example.com/a_(b)?c=1) on \`food\`, 5 * 2 \\_net\\_.`,
      'Back\\*. \\*Terms *of \\* use* apply [Guide \\[PDF\\]](https://example.com/guide).',
      '[![Photo](https://example.com/p.png)](https://example.com/p)',
      '| Card | Rate |\n| --- | :-: |\n| Gold | 4% |',
      '- *Paid* monthly',
    ].join('\n\n')
    const { id: crawlId } = await insertTestCrawl({ urlId, statusCode: 200, markdown })
    await insertTestCrawlChunksBulk([
      { urlId, crawlId, orderIndex: 0, markdown, contentSha256: sha256hex() },
    ])

    const result = await searchWeb({ query: token, limit: 10 })

    const match = result.results.find(r => r.url.id === urlId)
    expect(match!.snippet!.split(/\s+/).join(' ')).toBe(
      `Grocery cards The ⟦MARK⟧${token}⟦/MARK⟧ card pays 3% back on food, 5 * 2 _net_. Back*. *Terms of * use apply Guide [PDF]. Card Rate Gold 4% Paid monthly`,
    )
  })

  it.each([
    ['two strikethroughs', '~~$99~~ now ~~$89~~', '$99 now $89'],
    ['italic inside bold', '**Earn *unlimited* cash**', 'Earn unlimited cash'],
    ['bold inside CJK text', 'これは**重要**です', 'これは重要です'],
    ['underscore italic', '_italic_ and _a snake_case name_', 'italic and a snake_case name'],
    ['divider lines', 'above\n\n* * *\n\n***\n\n___\n\nbelow', 'above below'],
    ['a list inside a quote', 'intro\n\n> - item', 'intro item'],
    ['marks that are text', 'snake_case 5 * 2 \\*kept\\*', 'snake_case 5 * 2 *kept*'],
  ])('takes the Markdown marks off %s', async (_name, markdown, text) => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-marks-${randomUUID()}.com`,
      is_crawlable: true,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-marks-${randomUUID()}.com/page`,
      hostnameId,
    })
    // The headline trims short words off its ends, so the closing word is a long one.
    const page = `${token} ${markdown} finish`
    const { id: crawlId } = await insertTestCrawl({ urlId, statusCode: 200, markdown: page })
    await insertTestCrawlChunksBulk([
      { urlId, crawlId, orderIndex: 0, markdown: page, contentSha256: sha256hex() },
    ])

    const result = await searchWeb({ query: token, limit: 10 })

    const match = result.results.find(r => r.url.id === urlId)
    expect(match!.snippet!.split(/\s+/).join(' ')).toBe(`⟦MARK⟧${token}⟦/MARK⟧ ${text} finish`)
  })

  it('returns url-only match with snippet null and match_type url', async () => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-url-${randomUUID()}.com`,
      is_crawlable: true,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-url-${randomUUID()}.com/path/${token}/page`,
      hostnameId,
    })

    const result = await searchWeb({ query: token, limit: 10 })

    const match = result.results.find(r => r.url.id === urlId)
    expect(match!.match_type).toBe('url')
    expect(match!.snippet).toBeNull()
  })

  it('content results rank before url-string results', async () => {
    const token = searchToken()
    const contentHostnameId = await insertTestUrlHostname({
      hostname: `web-search-rank-content-${randomUUID()}.com`,
      is_crawlable: true,
    })
    const contentUrlId = await insertTestUrl({
      url: `https://web-search-rank-content-${randomUUID()}.com/page`,
      hostnameId: contentHostnameId,
    })
    const { id: crawlId } = await insertTestCrawl({
      urlId: contentUrlId,
      statusCode: 200,
      markdown: `Ranking test token ${token} in crawled content`,
    })
    await insertTestCrawlChunksBulk([
      {
        urlId: contentUrlId,
        crawlId,
        orderIndex: 0,
        markdown: `Ranking test token ${token} in crawled content`,
        contentSha256: sha256hex(),
      },
    ])

    const urlHostnameId = await insertTestUrlHostname({
      hostname: `web-search-rank-url-${randomUUID()}.com`,
      is_crawlable: true,
    })
    await insertTestUrl({
      url: `https://web-search-rank-url-${randomUUID()}.com/${token}/only-url`,
      hostnameId: urlHostnameId,
    })

    const result = await searchWeb({ query: token, limit: 25 })

    const contentIdx = result.results.findIndex(r => r.url.id === contentUrlId)
    const firstUrlIdx = result.results.findIndex(r => r.match_type === 'url')

    expect(contentIdx).toBeGreaterThanOrEqual(0)
    // There must be a url match, and it must come after the content match
    expect(firstUrlIdx).toBeGreaterThan(contentIdx)
  })

  it('blocked hostname is excluded from content and url branches', async () => {
    const token = searchToken()
    const blockedHostnameId = await insertTestUrlHostname({
      hostname: `web-search-blocked-${randomUUID()}.com`,
      is_crawlable: true,
      is_blocked: true,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-blocked-${randomUUID()}.com/${token}/page`,
      hostnameId: blockedHostnameId,
    })
    const { id: crawlId } = await insertTestCrawl({
      urlId,
      statusCode: 200,
      markdown: `Blocked hostname ${token} content`,
    })
    await insertTestCrawlChunksBulk([
      {
        urlId,
        crawlId,
        orderIndex: 0,
        markdown: `Blocked hostname ${token} content`,
        contentSha256: sha256hex(),
      },
    ])

    const result = await searchWeb({ query: token, limit: 25 })

    expect(result.results.find(r => r.url.id === urlId)).toBeUndefined()
  })

  it('excludes crawl for non-crawlable hostname from content results', async () => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-nocrawl-${randomUUID()}.com`,
      is_crawlable: false,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-nocrawl-${randomUUID()}.com/${token}/page`,
      hostnameId,
    })
    const { id: crawlId } = await insertTestCrawl({
      urlId,
      statusCode: 200,
      markdown: `Non-crawlable ${token} content`,
    })
    await insertTestCrawlChunksBulk([
      {
        urlId,
        crawlId,
        orderIndex: 0,
        markdown: `Non-crawlable ${token} content`,
        contentSha256: sha256hex(),
      },
    ])

    const result = await searchWeb({ query: token, limit: 25 })

    const match = result.results.find(r => r.url.id === urlId)
    expect(match?.match_type).not.toBe('content')
  })

  it('dedup: url matching both branches appears once with the snippet', async () => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-dedup-${randomUUID()}.com`,
      is_crawlable: true,
    })
    const urlId = await insertTestUrl({
      url: `https://web-search-dedup-${randomUUID()}.com/${token}/path`,
      hostnameId,
    })
    const { id: crawlId } = await insertTestCrawl({
      urlId,
      statusCode: 200,
      markdown: `Dedup test ${token} in markdown content`,
    })
    await insertTestCrawlChunksBulk([
      {
        urlId,
        crawlId,
        orderIndex: 0,
        markdown: `Dedup test ${token} in markdown content`,
        contentSha256: sha256hex(),
      },
    ])

    const result = await searchWeb({ query: token, limit: 25 })

    const matches = result.results.filter(r => r.url.id === urlId)
    expect(matches).toHaveLength(1)
    expect(matches[0].match_type).toBe('content')
    expect(matches[0].snippet).toContain('⟦MARK⟧')
  })

  it('short query (<3 chars) throws 400', async () => {
    await expect(searchWeb({ query: 'ab' })).rejects.toThrow(
      'Web search query must be at least 3 characters',
    )
  })

  it('pure-negative query returns empty results (no all-rows match)', async () => {
    const result = await searchWeb({ query: '-zzzzzzzunlikelyterm' })
    expect(result.results).toHaveLength(0)
  })

  it('page_info.has_next_page is false when the matches fit one page', async () => {
    const token = searchToken()
    const hostnameId = await insertTestUrlHostname({
      hostname: `web-search-pageinfo-${randomUUID()}.com`,
      is_crawlable: true,
    })
    await insertTestUrl({
      url: `https://web-search-pageinfo-${randomUUID()}.com/${token}/page`,
      hostnameId,
    })

    const result = await searchWeb({ query: token, limit: 10 })

    expect(result.page_info.has_next_page).toBe(false)
  })
})

// Letters only: a hex token containing digits can parse into several lexemes (for example an
// exponent-like run), which makes ts_rank order repeat counts unpredictably.
function searchToken(): string {
  return randomUUID()
    .replace(/-/g, '')
    .replace(/\d/g, d => 'ghijklmnop'[Number(d)]!)
}
