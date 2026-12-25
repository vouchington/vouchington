import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
import { updatePost } from '@/lib/api/client/post-mutations'
import { fetchPostDescendants } from '@/lib/api/client/posts'
import type { PostsResponseBody } from '@/types/api-responses'
import type { Post } from '@/types/posts'

describe('CommentTree with a reply it loaded', () => {
  const hidden = (comments: Post[]) => ({ ...served(comments), bookmarks: { '1': { hide: true } } })
  const firstList = {
    ...served([reply]),
    page_info: { has_next_page: true, end_cursor: 'next', start_cursor: null },
  }

  beforeEach(resetCommentApis)

  /** The parent starts hidden, so opening it loads the reply, with more replies to load. */
  async function loadReply() {
    vi.mocked(fetchPostDescendants).mockResolvedValueOnce(firstList)
    render(tree(hidden([parent])))
    await act(async () => {
      fireEvent.click(screen.getByTestId('comment-collapse-button'))
    })
  }

  async function loadMoreAfterAnEdit(list: PostsResponseBody) {
    await loadReply()
    const late = Promise.withResolvers<PostsResponseBody>()
    vi.mocked(fetchPostDescendants).mockReturnValueOnce(late.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await saveReply('New text')
    await act(async () => late.resolve(list))
    await reopenParent()
  }

  it('keeps the edit over a reply list read before it', async () => {
    await loadMoreAfterAnEdit(served([{ ...reply }]))

    expect(inReply().getByText('<p>New text</p>')).toBeVisible()
    fireEvent.click(inReply().getByRole('button', { name: 'Edit' }))
    expect(screen.getByDisplayValue('New text')).toBeVisible()
  })

  it('shows a newer change that a later reply list brings', async () => {
    await loadMoreAfterAnEdit(served([written(reply, 'Newer text', '2025-06-01T00:00:00Z')]))

    expect(inReply().getByText('<p>Newer text</p>')).toBeVisible()
    fireEvent.click(inReply().getByRole('button', { name: 'Edit' }))
    expect(screen.getByDisplayValue('Newer text')).toBeVisible()
  })

  it('keeps the second of two edits when the first response arrives last', async () => {
    await loadReply()
    const first = Promise.withResolvers<{ post: Post }>()
    vi.mocked(updatePost)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ post: written(reply, 'Third text', '2025-03-01T00:00:00Z') })
    await saveReply('Second text')
    // Collapsing the parent drops the pending form, so a second edit can start.
    await reopenParent()
    await saveReply('Third text')

    await act(async () =>
      first.resolve({ post: written(reply, 'Second text', '2025-02-01T00:00:00Z') }),
    )
    await reopenParent()

    expect(inReply().getByText('<p>Third text</p>')).toBeVisible()
    fireEvent.click(inReply().getByRole('button', { name: 'Edit' }))
    expect(screen.getByDisplayValue('Third text')).toBeVisible()
  })
})

describe('CommentTree with a served reply that a reply list reads again', () => {
  beforeEach(resetCommentApis)

  it('shows what the later read brings for the same version', async () => {
    const locked = { ...reply, locked_at: '2025-01-01T00:00:00Z' }
    vi.mocked(fetchPostDescendants).mockResolvedValueOnce(served([locked]))
    render(tree(served([parent, reply])))

    // Reopening a comment collapsed here fetches its replies again.
    await reopenParent()

    expect(inReply().getByRole('button', { name: 'Unlock' })).toBeVisible()
  })
})
