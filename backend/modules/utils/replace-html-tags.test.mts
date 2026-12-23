import { describe, expect, it } from 'vitest'
import { replaceHtmlTags } from './replace-html-tags.mts'

describe('replaceHtmlTags', () => {
  it.each([
    ['no tags', 'no tags'],
    ['<p>one</p><p>two</p>', '|one||two|'],
    ['a <b\nclass="x">c</b> d', 'a |c| d'],
    ['5 < 6 and 7 > 6', '5 | 6'],
    ['5 < 6', '5 < 6'],
    ['<p>text</p', '|text</p'],
    ['a > b', 'a > b'],
    ['<<b>>', '|>'],
    ['', ''],
  ])('replaces the tags in %j', (input, expected) => {
    expect(replaceHtmlTags(input, '|')).toBe(expected)
  })

  it('finishes on many unclosed tags', () => {
    const input = '<'.repeat(1_000_000)
    expect(replaceHtmlTags(input, ' ') === input).toBe(true)
  })
})
