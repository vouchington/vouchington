import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseEntityMentions } from './index.mts'
import { buildResolvedPostMention } from './post-resolutions.mts'

describe('buildResolvedPostMention', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([
    '!/review/root-review/comment/019c64e6-f720-7001-a001-000000000010',
    '!https://voucha.ai/review/root-review/comment/019c64e6-f720-7001-a001-000000000010',
  ])('preserves the original route when a comment root is unavailable: %s', raw => {
    vi.stubEnv('SITEMAP_BASE_URL', 'https://voucha.ai')
    const [mention] = parseEntityMentions(raw)
    expect(mention).toMatchObject({ type: 'post', source: 'comment_url' })
    if (mention?.type !== 'post') throw new Error('Expected a parsed post mention')

    const resolved = buildResolvedPostMention(
      mention,
      {
        id: mention.identifier,
        post_type: 'comment',
        root_post_id: 'unavailable-root',
      },
      new Map(),
    )

    expect(resolved).toMatchObject({
      url: `/review/unavailable-root/comment/${mention.identifier}`,
      displayText: raw,
      displayTitle: raw,
    })
  })
  it('links a blog post and a comment under it to the blog post page', () => {
    const [mention] = parseEntityMentions('!my-post')
    if (mention?.type !== 'post') throw new Error('Expected a parsed post mention')
    const root = { id: 'root-id', slug: 'my-post', title: 'My post', post_type: 'blog_post' }

    expect(buildResolvedPostMention(mention, root, new Map())).toMatchObject({
      url: '/blog-post/my-post',
    })
    expect(
      buildResolvedPostMention(
        mention,
        { id: 'comment-id', post_type: 'comment', root_post_id: root.id },
        new Map([['comment-id', root]]),
      ),
    ).toMatchObject({ url: '/blog-post/my-post/comment/comment-id' })
  })
})
