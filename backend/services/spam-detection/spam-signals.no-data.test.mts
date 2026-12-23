import { describe, expect, it } from 'vitest'
import { checkExcessiveLinks } from './spam-signals.mts'

describe('checkExcessiveLinks', () => {
  it.each([
    ['[text](https://example.com) and https://example.org', 2],
    ['[](https://example.com)', 1],
    ['[a [b](https://example.com)', 1],
    ['[https://example.com](https://example.com)', 1],
    ['[text](/relative) [text]', 0],
  ])('counts the links in %j', (markdown, linkCount) => {
    expect(checkExcessiveLinks(markdown).details).toMatchObject({ linkCount })
  })

  it('finishes on many unclosed brackets', () => {
    expect(checkExcessiveLinks('['.repeat(300_000)).details).toMatchObject({ linkCount: 0 })
  })
})
