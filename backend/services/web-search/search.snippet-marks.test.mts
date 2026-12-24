import { describe, it, expect } from 'vitest'
import { randomBytes, randomUUID } from 'node:crypto'
import { searchWeb } from './search.mts'
import {
  insertTestUrlHostname,
  insertTestUrl,
  insertTestCrawl,
  insertTestCrawlChunksBulk,
} from '@voucha/test-helpers'

describe('searchWeb snippet Markdown marks', () => {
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
      {
        urlId,
        crawlId,
        orderIndex: 0,
        markdown: page,
        contentSha256: randomBytes(32).toString('hex'),
      },
    ])

    const result = await searchWeb({ query: token, limit: 10 })

    const match = result.results.find(r => r.url.id === urlId)
    expect(match!.snippet!.split(/\s+/).join(' ')).toBe(`⟦MARK⟧${token}⟦/MARK⟧ ${text} finish`)
  })
})

// Letters only, as in search.test.mts: digits can split a token into several lexemes.
function searchToken(): string {
  return randomUUID()
    .replace(/-/g, '')
    .replace(/\d/g, d => 'ghijklmnop'[Number(d)]!)
}
