import { act, fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  inReply,
  parent,
  reopenParent,
  reply,
  resetCommentApis,
  served,
  tree,
} from '@/test-helpers/components/comments/comment-reopen-support'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'

describe('CommentTree when the comment above a saved reply is reopened', () => {
  beforeEach(resetCommentApis)

  const data = served([parent, reply])
  const saved = { ...data, bookmarks: { '2': { save: true } } }
  const click = (name: 'Save' | 'Saved') =>
    act(async () => {
      fireEvent.click(inReply().getByRole('button', { name }))
    })

  it('keeps a save', async () => {
    render(tree(data))
    await click('Save')

    await reopenParent()

    expect(inReply().getByRole('button', { name: 'Saved' })).toBeVisible()
  })

  it('keeps an unsave', async () => {
    render(tree(saved))
    await click('Saved')

    await reopenParent()

    expect(inReply().getByRole('button', { name: 'Save' })).toBeVisible()
    expect(unbookmarkEntity).toHaveBeenCalledWith('post', '2', 'save')
  })

  it('stays busy while the request runs, and goes back when it fails', async () => {
    const pending = Promise.withResolvers<never>()
    vi.mocked(bookmarkEntity).mockReturnValueOnce(pending.promise)
    render(tree(data))
    await click('Save')

    await reopenParent()
    expect(inReply().getByRole('button', { name: 'Saved' })).toBeDisabled()

    await act(async () => pending.reject(new Error('network')))
    expect(inReply().getByRole('button', { name: 'Save' })).toBeEnabled()
  })
})
