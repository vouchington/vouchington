import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeComment, makeData } from '@/test-helpers/components/comment-tree-fixtures'
import { useCommentTreeState } from '../use-comment-tree-state'

describe('deleting a comment', () => {
  it('keeps one redacted leaf through an omitted page and a stale page', () => {
    const parent = makeComment('1', 'root-1', 'alice')
    const reply = makeComment('2', parent.id, 'bob')
    const { result, rerender } = renderHook(
      data =>
        useCommentTreeState({
          currentUserId: 'user-1',
          data,
          isAdmin: false,
          rootPostId: 'root-1',
        }),
      { initialProps: makeData([parent, reply]) },
    )
    act(() => result.current.handleCommentChanged(reply.id, { kind: 'deleted' }))

    rerender(makeData([parent]))
    const children = result.current.commentNodes[0]!.children
    expect(children).toHaveLength(1)
    expect(children[0]).toMatchObject({
      html: null,
      post: {
        id: reply.id,
        placeholder_state: 'deleted',
        markdown: '',
        created_by: null,
        created_by_id: null,
      },
    })

    rerender(makeData([parent, reply]))
    expect(result.current.commentNodes[0]!.children).toHaveLength(1)
    expect(result.current.commentNodes[0]!.children[0]).toMatchObject({
      html: null,
      post: { placeholder_state: 'deleted', markdown: '', created_by: null },
    })
  })
})
