import { describe, expect, it } from 'vitest'
import { createRssFeedItemEmbeddingContent } from './content.mts'

const ids = { link: '', guid: '' }

describe('createRssFeedItemEmbeddingContent', () => {
  it('handles an empty item', () => {
    const result = createRssFeedItemEmbeddingContent(ids)
    expect(result.body).toBe('')
    expect(result.content_sha256).toHaveLength(32)
  })

  it('joins the title, body and categories without their markup', () => {
    const result = createRssFeedItemEmbeddingContent({
      ...ids,
      title: '<b>My</b> Title',
      markdown: 'Hello [world](https://example.com/a_(b)) ![photo](<https://example.com/a b.jpg>)',
      description: 'Unused description',
      categories: ['<em>Tech</em>', 'News'],
    })
    expect(result.title).toBe('My Title')
    expect(result.body).toBe('Hello world photo\nTech , News')
    expect(result.content).toBe('My Title\nHello world photo\nTech , News')
  })

  it('falls back to the description', () => {
    expect(
      createRssFeedItemEmbeddingContent({ ...ids, description: 'Use <T> when 1 < 2' }).body,
    ).toBe('Use <T> when 1 < 2')
  })

  it('changes its hash with the content', () => {
    const [a, b] = ['A', 'B'].map(title => createRssFeedItemEmbeddingContent({ ...ids, title }))
    expect(a!.content_sha256.equals(b!.content_sha256)).toBe(false)
  })
})
