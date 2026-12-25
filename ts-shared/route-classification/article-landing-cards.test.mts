import { describe, expect, it } from 'vitest'
import { landingPostsQuery, taggedReviewsHref } from './article-landing-cards.mts'

describe('article landing cards', () => {
  it('reads reviews by tag and experiences by type', () => {
    expect(landingPostsQuery({ kind: 'reviews', tag: 'credit-cards' })).toEqual({
      q: '#credit-cards',
      post_types: 'review',
    })
    expect(landingPostsQuery({ kind: 'experiences' })).toEqual({ post_types: 'experience' })
  })

  it('escapes the tag in the link to its reviews', () => {
    expect(taggedReviewsHref('credit-cards')).toBe('/reviews?q=%23credit-cards')
  })
})
