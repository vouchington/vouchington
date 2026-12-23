import { describe, expect, it } from 'vitest'
import { convertRssFeedItemBody, rssFeedItemSourceHash } from './content-markdown.mts'

const ids = { link: 'https://example.com/a', guid: 'a' }

describe('convertRssFeedItemBody', () => {
  it('replaces the HTML with Markdown', async () => {
    await expect(
      convertRssFeedItemBody({
        ...ids,
        body_html: '<p>One <b>two</b></p><main>Three</main><script>four</script>',
      }),
    ).resolves.toEqual({ ...ids, markdown: 'One **two**\n\nThree' })
  })

  it('keeps an item whose HTML nests too deeply, without its body', async () => {
    const item = { ...ids, description: 'Short' }
    await expect(
      convertRssFeedItemBody({ ...item, body_html: '<b>'.repeat(5000) }),
    ).resolves.toEqual(item)
  })
})

describe('rssFeedItemSourceHash', () => {
  it('changes with any crawled text and nothing else', () => {
    const item = {
      ...ids,
      title: 'Title',
      body_html: '<p>Body</p>',
      description: 'Body',
      categories: ['a'],
    }
    const hash = rssFeedItemSourceHash(item).toString('hex')
    expect(rssFeedItemSourceHash({ ...item, pubDate: '2026-01-01' }).toString('hex')).toBe(hash)
    for (const change of [
      { title: 'New' },
      { body_html: '<p>Body </p>' },
      { description: 'New' },
      { categories: [] },
    ]) {
      expect(rssFeedItemSourceHash({ ...item, ...change }).toString('hex')).not.toBe(hash)
    }
  })
})
