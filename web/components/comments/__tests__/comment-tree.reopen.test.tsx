import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeComment } from '@/test-helpers/components/comment-tree-fixtures'
import {
  inReply,
  parent,
  reopenParent,
  reply,
  resetCommentApis,
  saveReply,
  served,
  tree,
  written,
} from '@/test-helpers/components/comments/comment-reopen-support'
import { createPost, deletePost } from '@/lib/api/client/post-mutations'
import type { PostsResponseBody } from '@/types/api-responses'

describe('CommentTree when the comment above a changed reply is reopened', () => {
  beforeEach(resetCommentApis)

  it('keeps an edit of a served reply', async () => {
    render(tree(served([parent, reply])))
    await saveReply('New text')
    expect(inReply().getByText('<p>New text</p>')).toBeVisible()

    await reopenParent()

    expect(inReply().getByText('<p>New text</p>')).toBeVisible()
    expect(screen.queryByText('<p>Served text</p>')).not.toBeInTheDocument()
  })

  it('keeps a delete of a served reply', async () => {
    render(tree(served([parent, reply])))
    fireEvent.click(inReply().getByTestId('delete-comment-button'))
    await act(async () => {
      fireEvent.click(screen.getByTestId('comment-delete-confirm-button'))
    })

    await reopenParent()

    expect(inReply().getByTestId('comment-deleted-placeholder')).toBeVisible()
    expect(screen.queryByText('<p>Served text</p>')).not.toBeInTheDocument()
  })

  it('keeps a lock of a reply that a refresh does not read again', async () => {
    const data = served([parent, reply])
    const { rerender } = render(tree(data))
    await act(async () => {
      fireEvent.click(inReply().getByRole('button', { name: 'Lock' }))
    })
    // A refresh replaces the first page only, so a reply from a later page is the same object.
    rerender(tree({ ...data, posts: { ...data.posts, '1': { ...parent } } }))

    await reopenParent()

    expect(inReply().getByRole('button', { name: 'Unlock' })).toBeVisible()
    expect(inReply().queryByTestId('comment-reply-button')).not.toBeInTheDocument()
  })

  it('keeps a delete that finishes after its reply was collapsed away', async () => {
    const pending = Promise.withResolvers<never>()
    vi.mocked(deletePost).mockReturnValue(pending.promise)
    render(tree(served([parent, reply])))
    fireEvent.click(inReply().getByTestId('delete-comment-button'))
    fireEvent.click(screen.getByTestId('comment-delete-confirm-button'))
    fireEvent.click(screen.getAllByTestId('comment-collapse-button')[0]!)

    await act(async () => pending.resolve(undefined as never))
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('comment-collapse-button')[0]!)
    })

    expect(inReply().getByTestId('comment-deleted-placeholder')).toBeVisible()
  })
})

describe('CommentTree with a change it holds and a server copy', () => {
  beforeEach(resetCommentApis)

  async function editServed() {
    const view = render(tree(served([parent, reply])))
    await saveReply('New text')
    return view
  }

  it('keeps the edit over a copy read before it', async () => {
    const { rerender } = await editServed()

    rerender(tree(served([parent, { ...reply }])))

    expect(inReply().getByText('<p>New text</p>')).toBeVisible()
  })

  it('shows a change made elsewhere and read later', async () => {
    const { rerender } = await editServed()

    rerender(tree(served([parent, written(reply, 'Newer text', '2025-06-01T00:00:00Z')])))

    expect(inReply().getByText('<p>Newer text</p>')).toBeVisible()
    expect(screen.queryByText('<p>New text</p>')).not.toBeInTheDocument()
  })

  it('takes the lock state of a copy read after the lock', async () => {
    const { rerender } = render(tree(served([parent, reply])))
    await act(async () => {
      fireEvent.click(inReply().getByRole('button', { name: 'Lock' }))
    })
    rerender(tree(served([parent, { ...reply, locked_at: '2025-01-01T00:00:00Z' }])))
    expect(inReply().getByRole('button', { name: 'Unlock' })).toBeVisible()

    // Unlocked elsewhere, then read again.
    rerender(tree(served([parent, { ...reply }])))

    expect(inReply().getByRole('button', { name: 'Lock' })).toBeVisible()
    expect(inReply().getByTestId('comment-reply-button')).toBeVisible()
  })

  it('stays unlocked over a late copy that still has the lifted lock', async () => {
    const locked = { ...reply, locked_at: '2025-01-01T00:00:00Z' }
    const { rerender } = render(tree(served([parent, locked])))
    await act(async () => {
      fireEvent.click(inReply().getByRole('button', { name: 'Unlock' }))
    })

    rerender(tree(served([parent, { ...locked }])))

    expect(inReply().getByRole('button', { name: 'Lock' })).toBeVisible()
  })
})

describe('CommentTree with a comment posted on this page', () => {
  const posted = written(
    { ...makeComment('new-1', 'root-1', 'alice'), can_edit_content: true, can_lock: true },
    'First text',
    '2025-01-01T00:00:00Z',
  )

  beforeEach(resetCommentApis)

  async function post(data: PostsResponseBody) {
    vi.mocked(createPost).mockResolvedValue({ post: posted })
    const view = render(tree(data))
    fireEvent.change(screen.getByPlaceholderText('What are your thoughts?'), {
      target: { value: 'First text' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    })
    return view
  }

  it('takes a later read of the comment over the copy it posted', async () => {
    const { rerender } = await post(served([]))

    rerender(tree(served([{ ...posted, locked_at: '2025-02-01T00:00:00Z' }])))

    await waitFor(() =>
      expect(screen.queryByTestId('comment-reply-button')).not.toBeInTheDocument(),
    )
  })
})
