import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { createPost, updatePost } from '@/lib/api/client/post-mutations'
import { lockPost } from '@/lib/api/client/posts-lock'
import type { User } from '@/types/user'
import { CommentTree } from '../comment-tree'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/lib/api/client/posts-lock'), () => ({
  lockPost: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
  unlockPost: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
}))

const posted = {
  ...makeComment('new-1', 'root-1', 'alice'),
  can_edit_content: true,
  can_lock: true,
}

describe('CommentTree with a comment posted on this page', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(createPost).mockResolvedValue({ post: posted })
    vi.mocked(previewMarkdown).mockResolvedValue({ html: '<p>First text</p>' })
    renderWithAuth(
      <CommentTree
        data={makeData([])}
        rootPostId='root-1'
        rootPostType='discussion'
        rootLockedAt={null}
        isAdmin={false}
        hideDownCount={false}
      />,
      { id: 'user-1' } as User,
    )
    fireEvent.change(screen.getByPlaceholderText('What are your thoughts?'), {
      target: { value: 'First text' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    })
  })

  it('removes Reply and Quote once it is locked, and returns them once unlocked', async () => {
    expect(screen.getByTestId('comment-reply-button')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Lock' }))
    await waitFor(() =>
      expect(screen.queryByTestId('comment-reply-button')).not.toBeInTheDocument(),
    )
    expect(lockPost).toHaveBeenCalledExactlyOnceWith('new-1')
    expect(screen.queryByRole('button', { name: 'Quote' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByTestId('comment-reply-button')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Quote' })).toBeVisible()
  })

  it('keeps an edit when it is locked afterwards', async () => {
    vi.mocked(updatePost).mockResolvedValue({ post: { ...posted, markdown: 'Second text' } })
    vi.mocked(previewMarkdown).mockResolvedValue({ html: '<p>Second text</p>' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('<p>Second text</p>')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Lock' }))
    await waitFor(() =>
      expect(screen.queryByTestId('comment-reply-button')).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeVisible()
    expect(screen.getByText('<p>Second text</p>')).toBeVisible()
  })
})
