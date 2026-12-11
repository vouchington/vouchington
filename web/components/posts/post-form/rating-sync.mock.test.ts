import { describe, expect, it, vi } from 'vitest'
import { replacePostRatings } from '@/lib/api/client/post-mutations'
import type { Post } from '@/types/posts'
import { syncReviewRatings } from './rating-sync'

vi.mock(import('@/lib/api/client/post-mutations'), async importOriginal => ({
  ...(await importOriginal()),
  replacePostRatings: vi.fn<typeof replacePostRatings>(),
}))

describe('syncReviewRatings', () => {
  it('sends the final rating set in one request', async () => {
    const post = {
      id: 'post-1',
      review_topic_ratings: [{ topic_id: 'old', rating: 3, order_index: 0 }],
    } as Post
    await syncReviewRatings(post, post, [
      { key: 'new', topicId: 'new', topicName: 'New', rating: 4 },
    ])
    expect(replacePostRatings).toHaveBeenCalledWith(
      'post-1',
      [{ topic_id: 'new', rating: 4, order_index: 0 }],
      [{ topic_id: 'old', rating: 3, order_index: 0 }],
    )
  })
})
