import {
  mockDiscussion,
  mockRouterPush,
  mockSetPostImages,
  mockToastError,
  mockUpdatePost,
} from '@/test-helpers/components/posts/post-form-images.mock-support'
import { replacePostRatings } from '@/lib/api/client/post-mutations'
import { ApiError } from '@vouchington/api-client'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { PostForm } from '../post-form'
import type { Post } from '@/types/posts'

const mockReplacePostRatings = vi.mocked(replacePostRatings)

describe('PostForm review ratings after a photo conflict', () => {
  it('retries a caption against the last saved ratings without overwriting a concurrent edit', async () => {
    const review: Post = {
      ...mockDiscussion,
      post_type: 'review',
      id: 'review-1',
      markdown:
        'The ferry ride offered a view of the beach and the bay. Our guide explained where to find the walking paths and which trails to avoid during high tide. We had time to visit the lake and eat lunch before the last ferry left.',
      review_topic_ratings: [
        { topic_id: 'topic-1', rating: 3, order_index: 0, updated_at: '2024-01-15T10:00:00Z' },
        { topic_id: 'topic-2', rating: 4, order_index: 1, updated_at: '2024-01-15T10:00:00Z' },
      ],
      images: [
        {
          image_id: 'img-1',
          placement_id: 'placement-1',
          placement_revision: 0,
          order_index: 0,
          caption: '',
        },
      ],
    }
    mockUpdatePost.mockResolvedValue({ post: review })
    mockSetPostImages.mockRejectedValue(
      new ApiError('Post images changed', 409, { code: 'POST_IMAGES_CHANGED' }),
    )
    const { rerender } = render(
      <PostForm
        postType='review'
        post={review}
      />,
    )
    const caption = screen.getByPlaceholderText('Caption (optional)')
    fireEvent.change(caption, { target: { value: 'Keep this draft' } })
    const stars = screen.getAllByRole('radio', { name: /star/i })
    fireEvent.click(stars[4]!)
    const save = screen.getByText('Save Changes')
    fireEvent.click(save)
    await waitFor(() => expect(mockSetPostImages).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(save).toBeEnabled())
    expect(mockReplacePostRatings).toHaveBeenCalledTimes(1)
    fireEvent.click(save)
    await waitFor(() => expect(mockSetPostImages).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(save).toBeEnabled())
    expect(mockReplacePostRatings).toHaveBeenCalledTimes(1)
    expect(caption).toHaveValue('Keep this draft')

    // Another editor's rating reaches the props, but the draft is still based on our 5.
    rerender(
      <PostForm
        postType='review'
        post={{
          ...review,
          review_topic_ratings: review.review_topic_ratings!.map((rating, index) =>
            index === 0 ? { ...rating, rating: 2 } : rating,
          ),
        }}
      />,
    )
    mockReplacePostRatings.mockRejectedValueOnce(new ApiError('Stale ratings', 409))
    fireEvent.click(stars[2]!)
    fireEvent.click(save)
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining('Stale ratings')),
    )
    expect(mockReplacePostRatings).toHaveBeenLastCalledWith(
      'review-1',
      [
        { topic_id: 'topic-1', rating: 3, order_index: 0 },
        { topic_id: 'topic-2', rating: 4, order_index: 1 },
      ],
      [
        { topic_id: 'topic-1', rating: 5, order_index: 0 },
        { topic_id: 'topic-2', rating: 4, order_index: 1 },
      ],
    )
    expect(mockRouterPush).not.toHaveBeenCalled()
    expect(mockSetPostImages).toHaveBeenCalledTimes(2)
    expect(caption).toHaveValue('Keep this draft')
    await waitFor(() => expect(save).toBeEnabled())
  })
})
