import { describe, expect, it } from 'vitest'
import { visibleRssText } from './rss-text-fields.mts'

describe('visibleRssText', () => {
  it('separates markup but preserves adjacent literal text', () => {
    expect(visibleRssText('a<3<p>b</p>c')).toBe('a<3 b c')
  })
  it('keeps image descriptions in text order and decodes entities once', () => {
    expect(
      visibleRssText(`<p>Start<IMG title='A > B' ALT="Tom &amp; Jerry"/><img alt='End'></p>`),
    ).toBe('Start Tom & Jerry End')
  })
  it.each([
    ['Why a<b matters', 'Why a<b matters'],
    ['I </3 Mondays', 'I </3 Mondays'],
    ['x </b and more', 'x </b and more'],
    ['Read <a href="https://example.org>this</a> now', 'Read this now'],
    ['Before <!-- never closed', 'Before <!-- never closed'],
    ['<p>One</p><p title="a > b', 'One b'],
  ])('keeps the text after an unfinished tag in %s', (input, expected) => {
    expect(visibleRssText(input)).toBe(expected)
  })
  it.each([
    ['<iframe src="https://example.org/v"/><p>Hello</p>', 'Hello'],
    ['<iframe><p>x</p></iframe>', 'x'],
    ['<title/><p>Hello</p>', 'Hello'],
  ])('reads %s as ordinary markup', (input, expected) => {
    expect(visibleRssText(input)).toBe(expected)
  })
  it('skips comments, CDATA sections and declarations', () => {
    expect(visibleRssText('<!DOCTYPE html>a<!-- <p>b</p> --><![CDATA[c]]><?x d?>e')).toBe('a e')
  })
})
