import { describe, expect, it } from 'vitest'
import { omitFoldedQuotes } from '../comment-quotes'

describe('Linked comment quotes', () => {
  it('omits a folded source nested in another quote and keeps both replies', () => {
    const source = '<blockquote><p>Hidden</p></blockquote>'
    const link = '<p><a href="/discussion/root/comment/1">View source</a></p>'
    const html = `<blockquote>${source}${link}<p>Bob</p></blockquote><p><a href="/discussion/root/comment/2">View reply</a></p><p>Carol</p>`
    expect(omitFoldedQuotes(html, ['1'])).toBe(html.replace(source, ''))
    expect(omitFoldedQuotes(html, ['3'])).toBe(html)
  })
})
