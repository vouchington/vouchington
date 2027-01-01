import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeComment } from '@/test-helpers/components/comment-tree-fixtures'
import {
  edited,
  inReply,
  parent,
  reply,
  resetCommentApis,
  saveReply,
  served,
  tree,
} from '@/test-helpers/components/comments/comment-reopen-support'
import { createPost, updatePost } from '@/lib/api/client/post-mutations'

describe('CommentTree during a write', () => {
  beforeEach(resetCommentApis)

  async function collapseDuringSave() {
    const save = Promise.withResolvers<Awaited<ReturnType<typeof updatePost>>>()
    vi.mocked(updatePost).mockReturnValueOnce(save.promise)
    render(tree(served([parent, reply])))
    await saveReply('Saved')
    const toggle = inReply().getByTestId('comment-collapse-button')
    fireEvent.click(toggle)
    return {
      toggle,
      finish: () =>
        act(async () => save.resolve({ post: edited('Saved', '2025-01-01T00:00:00Z') })),
    }
  }

  it('keeps an edit typed after re-expanding during a save', async () => {
    const { toggle, finish } = await collapseDuringSave()
    expect(inReply().queryByRole('textbox')).toBeNull()
    fireEvent.click(toggle)
    const next = inReply().getByRole('textbox')
    next.focus()
    fireEvent.change(next, { target: { value: 'Keep editing' } })
    await finish()
    expect(next).toHaveValue('Keep editing')
    await waitFor(() => expect(next).toHaveFocus())
    fireEvent.click(inReply().getByRole('button', { name: 'Cancel' }))
    expect(inReply().getByText('<p>Saved</p>')).toBeVisible()
  })

  it.each(['before', 'after'])('closes an untouched edit re-expanded %s success', async when => {
    const { toggle, finish } = await collapseDuringSave()
    if (when === 'before') fireEvent.click(toggle)
    await finish()
    if (when === 'after') fireEvent.click(toggle)
    expect(inReply().queryByRole('textbox')).toBeNull()
    expect(inReply().getByText('<p>Saved</p>')).toBeVisible()
  })

  async function sendReply() {
    const send = Promise.withResolvers<Awaited<ReturnType<typeof createPost>>>()
    vi.mocked(createPost).mockReturnValueOnce(send.promise)
    render(tree(served([parent, reply])))
    fireEvent.click(inReply().getByTestId('comment-reply-button'))
    fireEvent.change(inReply().getByRole('textbox'), { target: { value: 'Sent' } })
    await act(async () => fireEvent.click(inReply().getByTestId('comment-reply-submit')))
    return () =>
      act(async () => send.resolve({ post: { ...makeComment('3', reply.id), markdown: 'Sent' } }))
  }

  it('closes an untouched reply re-expanded during a send', async () => {
    const finish = await sendReply()
    const toggle = inReply().getByTestId('comment-collapse-button')
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    expect(inReply().getByRole('textbox')).toBeVisible()
    await finish()
    expect(inReply().queryByRole('textbox')).toBeNull()
    expect(inReply().getByText('<p>Sent</p>')).toBeVisible()
  })

  it.each(['comment-collapse-button', 'comment-reply-button'])(
    'keeps the next draft after reopening with %s and reports the pending send',
    async button => {
      const finish = await sendReply()
      const toggle = inReply().getByTestId(button)
      fireEvent.click(toggle)
      expect(inReply().queryByRole('textbox')).toBeNull()
      expect(inReply().getByText('Posting...')).toBeVisible()
      fireEvent.click(toggle)
      const next = inReply().getByRole('textbox')
      expect(inReply().getByText('Posting...')).toBeVisible()
      next.focus()
      fireEvent.change(next, { target: { value: 'Keep replying' } })
      expect(inReply().getByTestId('comment-reply-submit')).toBeDisabled()
      await finish()
      expect(inReply().getByText('<p>Sent</p>')).toBeVisible()
      expect(inReply().queryByText('Posting...')).toBeNull()
      expect(next).toHaveValue('Keep replying')
      await waitFor(() => expect(next).toHaveFocus())
    },
  )

  async function reopenDuringFailedEdit() {
    const save = Promise.withResolvers<never>()
    vi.mocked(updatePost).mockReturnValueOnce(save.promise)
    render(tree(served([parent, reply])))
    await saveReply('Failed edit')
    const toggle = inReply().getByTestId('comment-collapse-button')
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    return () => act(async () => save.reject(new Error('Server unavailable')))
  }

  it('preserves a newer edit when the first request fails', async () => {
    const fail = await reopenDuringFailedEdit()
    const field = inReply().getByRole('textbox')
    fireEvent.change(field, { target: { value: 'Newer' } })
    await fail()
    expect(field).toHaveValue('Newer')
  })

  it('honors explicit cancellation even if a previous request fails later', async () => {
    const fail = await reopenDuringFailedEdit()
    fireEvent.click(inReply().getByRole('button', { name: 'Cancel' }))
    await fail()
    fireEvent.click(inReply().getByRole('button', { name: 'Edit' }))
    expect(inReply().getByRole('textbox')).toHaveValue('Served text')
  })
})
