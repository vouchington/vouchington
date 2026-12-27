import '@/test-helpers/components/comments/comment-node.mock-support'
import { makeCommentPost } from '@/test-helpers/components/comments/comment-node-fixtures'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeData } from '@/test-helpers/components/comment-tree-fixtures'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { deletePost, updatePost } from '@/lib/api/client/post-mutations'
import { PublishedCommentChange } from '../published-comment-change'
import { CommentTree } from '../comment-tree'

vi.mock(import('@/lib/auth/context'), () => ({
  useAuth: () => ({ currentUser: { id: 'user-1' }, isAuthenticated: true }) as never,
}))

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  deletePost: vi.fn<VitestLooseMock>(),
  updatePost: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/markdown'), () => ({
  previewMarkdown: vi.fn<VitestLooseMock>(),
}))

const post = makeCommentPost({ can_delete: true, can_edit_content: true })

describe('CommentNode for its author', () => {
  const recordChange = vi.fn<VitestLooseMock>()
  beforeEach(() => {
    vi.clearAllMocks()
    // The tree holds what an edit or delete changed. A locked thread has no reply box of its own.
    render(
      <PublishedCommentChange value={recordChange}>
        <CommentTree
          data={{ ...makeData([post]), markdown_to_html: { c1: '<p>Hello</p>' } }}
          rootPostId='root-1'
          rootPostType='discussion'
          rootLockedAt='2026-01-01T00:00:00Z'
          isAdmin={false}
          hideDownCount={false}
        />
      </PublishedCommentChange>,
    )
  })

  it('shows the new text and keeps the actions after an edit', async () => {
    // The API sends no permission flags with an edit.
    vi.mocked(updatePost).mockResolvedValue({ post: makeCommentPost({ markdown: 'Edited' }) })
    vi.mocked(previewMarkdown).mockResolvedValue({ html: '<p>Edited</p>' })

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Edited' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('<p>Edited</p>')).toBeVisible()
    expect(updatePost).toHaveBeenCalledExactlyOnceWith('c1', { markdown: 'Edited' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })

  it('keeps the old text when an edit is cancelled', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Edited' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByText('<p>Hello</p>')).toBeVisible()
    expect(updatePost).not.toHaveBeenCalled()
  })

  it('removes the text and the author after a delete', async () => {
    vi.mocked(deletePost).mockResolvedValue(undefined as never)

    fireEvent.click(screen.getByTestId('delete-comment-button'))
    fireEvent.click(screen.getByTestId('comment-delete-confirm-button'))

    await waitFor(() => expect(screen.queryByText('<p>Hello</p>')).not.toBeInTheDocument())
    expect(deletePost).toHaveBeenCalledExactlyOnceWith('c1')
    expect(recordChange).toHaveBeenCalledExactlyOnceWith(
      'deleted',
      expect.objectContaining({ id: 'c1' }),
    )
    expect(screen.queryByTestId('user-link')).not.toBeInTheDocument()
  })

  it('keeps the keyboard focus on the comment through an edit', () => {
    const edit = screen.getByRole('button', { name: 'Edit' })
    edit.focus()
    fireEvent.click(edit)
    expect(screen.getByRole('textbox')).toHaveFocus()

    const cancel = screen.getByRole('button', { name: 'Cancel' })
    cancel.focus()
    fireEvent.click(cancel)
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus()
  })
})
