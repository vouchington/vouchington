import { describe, expect, it } from 'vitest'
import { buildPostTab } from '../topic-detail-tabs-helpers'

describe('topic tab lower bounds', () => {
  it('retains the plus when the public count is capped', () => {
    const tab = buildPostTab(
      {
        count: { discussions: 0, reviews: 1, experiences: 0, news: 0, latest: 0 },
        count_capped: {
          discussions: false,
          reviews: true,
          experiences: false,
          latest: false,
          news: false,
        },
      },
      {
        countKey: 'reviews',
        label: 'Reviews',
        name: 'reviews',
        path: '/topic/reviews',
        isActive: false,
      },
    )
    expect(tab).toEqual({ name: 'reviews', label: 'Reviews (1+)', path: '/topic/reviews' })
  })
  it('keeps a zero lower-bound tab visible without a plus marker', () => {
    const tab = buildPostTab(
      {
        count: { discussions: 0, reviews: 0, experiences: 0, news: 0, latest: 0 },
        count_capped: {
          discussions: false,
          reviews: true,
          experiences: false,
          latest: false,
          news: false,
        },
      },
      {
        countKey: 'reviews',
        label: 'Reviews',
        name: 'reviews',
        path: '/topic/reviews',
        isActive: false,
      },
    )
    expect(tab).toEqual({ name: 'reviews', label: 'Reviews (0)', path: '/topic/reviews' })
  })
})
