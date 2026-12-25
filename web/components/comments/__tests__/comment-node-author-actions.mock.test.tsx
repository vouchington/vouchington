import '@/test-helpers/components/comments/comment-node.mock-support'
import {
  createCommentNodeProps,
  makeCommentNode,
  makeCommentPost,
} from '@/test-helpers/components/comments/comment-node-fixtures'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { deletePost, updatePost } from '@/lib/api/client/post-mutations'
import { CommentNode } from '../comment-node'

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
  beforeEach(() => {
    vi.clearAllMocks()
    render(
      <CommentNode
        {...createCommentNodeProps()}
        node={makeCommentNode(post)}
      />,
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
