import { describe, expect, it } from 'vitest'
import { getPostCommentPagePath, getPostPagePath, hasPostPage } from './post-paths.mts'

describe('getPostPagePath', () => {
  it.each([
    ['review', '/review/best-cards'],
    ['blog_post', '/blog-post/best-cards'],
    ['topic_recommendation', '/discussion/best-cards'],
    ['toString', '/discussion/best-cards'],
  ])('gives %s the page %s', (postType, path) => {
    expect(getPostPagePath(postType, 'best-cards')).toBe(path)
  })
})

describe('hasPostPage', () => {
  it('leaves out comments, which live on the page of their root post', () => {
    expect(hasPostPage('comment')).toBe(false)
    expect(hasPostPage('story')).toBe(true)
  })
})

describe('getPostCommentPagePath', () => {
  it('places a comment below its root post page', () => {
    expect(getPostCommentPagePath('article', 'root-slug', 'comment-id')).toBe(
      '/article/root-slug/comment/comment-id',
    )
  })
})
