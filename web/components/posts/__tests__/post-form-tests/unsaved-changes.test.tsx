import {
  mockCreatePost,
  mockRouterPush,
} from '@/test-helpers/components/posts/post-form.mock-support'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { PostForm } from '../../post-form'

function typePost(value: string) {
  fireEvent.input(screen.getByPlaceholderText('Write your post...'), { target: { value } })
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
})
