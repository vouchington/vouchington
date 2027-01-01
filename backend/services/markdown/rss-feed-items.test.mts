import { getContentFromHtml } from '@jongleberry/vurst-html'
import { describe, expect, it } from 'vitest'
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { renderRssFeedItemContentHtml } from './rss-feed-items.mts'

async function crawlAndRender(html: string): Promise<string> {
  const { content } = await getContentFromHtml(Buffer.from(html), {
    contentSelectors: ['body'],
    escapeText: true,
  })
  return (await renderRssFeedItemContentHtml([{ id: 'a', data: { markdown: content } }])).a ?? ''
}

describe('renderRssFeedItemContentHtml', () => {
  // The crawler stores feed HTML as Markdown. If text is not escaped on the way in, or the renderer
  // reads more syntax than the converter escapes, a feed can put markup on the page.
  it.each([
    ['&lt;script&gt;x&lt;/script&gt;', '&lt;script&gt;x&lt;/script&gt;'],
    ['[a](javascript:x)', '[a](javascript:x)'],
    ['![a](https://e.com/i.png)', '![a](<a '],
    ['5 * 3 * 2 _x_ ~~y~~ `z`', '5 * 3 * 2 _x_ ~~y~~ `z`'],
    ['# Not a heading', '<p># Not a heading</p>'],
    ['&amp;lt;b&amp;gt;', '&amp;lt;b&amp;gt;'],
  ])('shows the text %s as text', async (html, expected) => {
    expect(await crawlAndRender(`<p>${html}</p>`)).toContain(expected)
  })

  it('keeps structure and removes active content', async () => {
    const html = await crawlAndRender(
      '<h2>Title</h2><p>A <strong>bold</strong> <a href="https://e.com" onclick="x()">link</a>' +
        '<a href="javascript:x()">bad</a></p><ul><li>One</li></ul><script>x()</script>' +
        '<iframe src="https://e.com"></iframe><img src="https://e.com/i.png" alt="photo">',
    )
    expect(html).toContain('<h2>Title</h2>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<li>One</li>')
    expect(html).toMatch(/<a [^>]*href="https:\/\/e\.com"[^>]*>link<\/a>/)
    expect(html).toMatch(/<img [^>]*src="[^"]*\/sideload\/[^"]*"/)
    expect(html).not.toMatch(/<script|<iframe|onclick|javascript:/)
  })

  it('leaves out items without a body', async () => {
    const html = await renderRssFeedItemContentHtml([
      { id: 'a', data: { markdown: 'First' } },
      { id: 'b', data: {} },
      { id: 'c', data: { markdown: 'Third' } },
    ])
    expect(html).toEqual({ a: '<p>First</p>', c: '<p>Third</p>' })
  })

  it('renders pages over the batch size of the renderer', async () => {
    const markdown = 'word '.repeat(1024 * 1024)
    const html = await renderRssFeedItemContentHtml(
      ['a', 'b', 'c'].map(id => ({ id, data: { markdown } })),
    )
    expect(Object.keys(html)).toEqual(['a', 'b', 'c'])
  })

  it('reports a body the renderer refuses and still renders the others', async () => {
    const html = await renderRssFeedItemContentHtml([
      { id: 'a', data: { markdown: 'x'.repeat(10 * 1024 * 1024 + 1) } },
      { id: 'b', data: { markdown: 'Second' } },
    ])
    expect(html).toEqual({ b: '<p>Second</p>' })
    expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
  })
})
