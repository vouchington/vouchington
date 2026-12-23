import { describe, expect, it } from 'vitest'
import { checkExcessiveLinks, checkLowQualityText } from './spam-signals.mts'

describe('checkExcessiveLinks', () => {
  it.each([
    ['[text](https://example.com) and https://example.org', 2],
    ['[](https://example.com)', 1],
    ['[a [b](https://example.com)', 1],
    ['[https://example.com](https://example.com)', 1],
    ['[text](/relative) [text]', 0],
    ['[a](https://example.com/a](b))', 1],
    ['[a](https://example.com [b](https://example.org)', 2],
    ['[a](https://example.com', 0],
  ])('counts the links in %j', (markdown, linkCount) => {
    expect(checkExcessiveLinks(markdown).details).toMatchObject({ linkCount })
  })

  it('finishes on many unclosed brackets', () => {
    expect(checkExcessiveLinks('['.repeat(300_000)).details).toMatchObject({ linkCount: 0 })
  })

  it('finishes on many unclosed links', () => {
    const { details } = checkExcessiveLinks('[](http://a'.repeat(200_000))
    expect(details).toMatchObject({ linkCount: 199_999 })
  })
})

describe('checkLowQualityText', () => {
  it('finds repeated words in a post with very many distinct words', () => {
    // no-mistakes-disable-next-line test-fixture-size-cap: the crash needs more than 130,000 words; this is one in-memory string, not rows.
    const distinct = Array.from({ length: 200_000 }, (_, index) => `w${index.toString(36)}`)
    const markdown = [...distinct, ...Array<string>(5).fill('again')].join(' ')
    expect(checkLowQualityText(markdown).details).toMatchObject({ signals: ['repetitive_words'] })
  })
})
