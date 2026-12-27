import {
  mockCreatePost,
  mockRouterPush,
} from '@/test-helpers/components/posts/post-form.mock-support'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { uploadPostProof } from '@/lib/api/client/post-proof'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PostForm } from '../../post-form'

function typePost(value: string) {
  fireEvent.input(screen.getByPlaceholderText('Write your post...'), { target: { value } })
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText('Attempt'), { target: { value: 'apply' } })
  fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'approved' } })
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-01' } })
}

describe('PostForm unsaved text', () => {
  beforeEach(() => {
    mockCreatePost.mockReset()
    mockRouterPush.mockReset()
  })

  it.each(['discussion', 'review', 'experience'] as const)(
    'asks before leaving a %s only once something is typed',
    postType => {
      renderWithSiteLink(<PostForm postType={postType} />)
      expect(askedBeforeLeaving()).toBe(false)
      typePost('Ten minutes of writing')
      expect(askedBeforeLeaving()).toBe(true)
    },
  )

  it('asks until the post is saved, also while it is being sent and after a failure', async () => {
    renderWithSiteLink(<PostForm postType='discussion' />)
    fireEvent.input(screen.getByLabelText(/title/i), { target: { value: 'My title' } })
    typePost('Ten minutes of writing')
    mockCreatePost.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => expect(screen.getByText('Post')).toBeEnabled())
    expect(mockCreatePost).toHaveBeenCalledTimes(1)
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    const { promise, resolve } = Promise.withResolvers<never>()
    mockCreatePost.mockReturnValueOnce(promise)
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => expect(mockCreatePost).toHaveBeenCalledTimes(2))
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    resolve({ post: { id: 'post-1', post_type: 'discussion', slug: 'my-title' } } as never)
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalled())
    expect(askedBeforeLeaving()).toBe(false)
  })

  it('asks until the proof of a saved experience is uploaded', async () => {
    mockCreatePost.mockResolvedValueOnce({
      post: { id: 'experience-1', post_type: 'experience' },
    } as never)
    const { promise, resolve } = Promise.withResolvers<never>()
    vi.mocked(uploadPostProof).mockReturnValueOnce(promise)
    renderWithSiteLink(
      <PostForm
        postType='experience'
        initialExperienceTopic={{ id: 'card-1', name: 'Test Card', vertical: 'credit_card' }}
        currentUserId='author-1'
      />,
    )
    fireEvent.change(screen.getByLabelText(/optional proof/i), {
      target: { files: [new File(['proof'], 'approval.pdf', { type: 'application/pdf' })] },
    })
    typePost('Applied last week')
    fillRequiredFields()
    await waitFor(() => expect(screen.getByText('Post')).toBeEnabled())
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => expect(uploadPostProof).toHaveBeenCalled())
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    resolve(undefined as never)
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/experience/experience-1'))
    expect(askedBeforeLeaving()).toBe(false)
  })
})
