import {
  mockDiscussion,
  mockRouterPush,
  mockSetPostImages,
  mockToastError,
  mockUpdatePost,
} from '@/test-helpers/components/posts/post-form-images.mock-support'
import { replacePostRatings } from '@/lib/api/client/post-mutations'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { PostForm } from '../post-form'
import type { Post } from '@/types/posts'

const mockReplacePostRatings = vi.mocked(replacePostRatings)

describe('PostForm review retries', () => {
  beforeEach(() => vi.clearAllMocks())

  it('saves restored text after the first submission saved text but failed to save ratings', async () => {
    const review: Post = {
      ...mockDiscussion,
      post_type: 'review',
      id: 'review-2',
      markdown:
        'The crew helped us get our bags onto the train and find seats together. We had a good view of the countryside from our window and plenty of room for our bags. The train arrived just in time for our bus connection.',
      review_topic_ratings: [
        { topic_id: 'topic-1', rating: 3, order_index: 0, updated_at: '2024-01-15T10:00:00Z' },
      ],
    }
    const changed = {
      title: 'Edited title',
      markdown: `${review.markdown} I would book this train again.`,
    }
    mockUpdatePost
      .mockResolvedValueOnce({ post: { ...review, ...changed } })
      .mockResolvedValueOnce({ post: review })
    mockReplacePostRatings.mockRejectedValueOnce(new ApiError('Stale ratings', 409))
    render(
      <PostForm
        postType='review'
        post={review}
      />,
    )
    const title = screen.getByTestId('post-form-title-input')
    const text = screen.getByTestId('post-form-content-textarea')
    const save = screen.getByText('Save Changes')
    fireEvent.change(title, { target: { value: changed.title } })
    fireEvent.change(text, { target: { value: changed.markdown } })
    fireEvent.click(screen.getByTestId('star-rating-5'))
    fireEvent.click(save)
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining('Stale ratings')),
    )
    expect(mockUpdatePost).toHaveBeenCalledWith(review.id, expect.objectContaining(changed))
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.change(title, { target: { value: review.title } })
    fireEvent.change(text, { target: { value: review.markdown } })
    fireEvent.click(screen.getByTestId('star-rating-3'))
    fireEvent.click(save)
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalled())
    expect(mockUpdatePost).toHaveBeenLastCalledWith(
      review.id,
      expect.objectContaining({ title: review.title, markdown: review.markdown }),
    )
    expect(mockReplacePostRatings).toHaveBeenCalledTimes(1)
  })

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
