import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import { CommentTree } from '../comment-tree'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { createPost } from '@/lib/api/client/post-mutations'
import type { User } from '@/types/user'

function openReply() {
  renderWithAuth(
    <CommentTree
      data={makeData([makeComment('1', 'root-1', 'alice')])}
      rootPostId='root-1'
      rootPostType='discussion'
      rootLockedAt={null}
      isAdmin={false}
      hideDownCount={false}
    />,
    { id: 'user-1' } as User,
  )
  const opener = screen.getByTestId('comment-reply-button')
  opener.focus()
  fireEvent.click(opener)
  return { opener, form: within(screen.getByTestId('comment-reply-textarea').closest('form')!) }
}

describe('CommentTree reply focus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('returns to the Reply button after Cancel', () => {
    const { opener, form } = openReply()
    const cancel = form.getByTestId('comment-reply-cancel')
    cancel.focus()
    fireEvent.click(cancel)
    expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('returns to the Reply button after the reply is posted', async () => {
    vi.mocked(createPost).mockResolvedValueOnce({ post: makeComment('2', '1', 'bob') })
    vi.mocked(previewMarkdown).mockResolvedValueOnce({ html: '<p>Reply</p>' })
    const { opener, form } = openReply()
    fireEvent.change(form.getByTestId('comment-reply-textarea'), { target: { value: 'Reply' } })
    const submit = form.getByTestId('comment-reply-submit')
    submit.focus()
    await act(async () => {
      fireEvent.click(submit)
    })
    await waitFor(() => {
      expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
    })
    expect(opener).toHaveFocus()
  })
})
