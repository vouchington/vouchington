import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeComment, makeData } from '@/test-helpers/components/comment-tree-fixtures'
import type { Post } from '@/types/posts'
import { useCommentTreeState } from '../use-comment-tree-state'

function renderThread(comments: Post[]) {
  return renderHook(
    data =>
      useCommentTreeState({
        currentUserId: 'user-1',
        data,
        isAdmin: false,
        rootPostId: 'root-1',
      }),
    { initialProps: makeData(comments) },
  )
}

describe('deleting a comment', () => {
  const parent = makeComment('1', 'root-1', 'alice')
  const reply = makeComment('2', parent.id, 'bob')

  it.each(['last', 'only'])('keeps a deleted %s reply ahead of a replacement', position => {
    const earlier = position === 'last' ? [makeComment('3', parent.id)] : []
    const replacement = makeComment('4', parent.id)
    const { result, rerender } = renderThread([parent, ...earlier, reply])
    act(() => result.current.handleCommentChanged(reply.id, { kind: 'deleted' }))
    act(() => result.current.handleCommentAdded(parent.id, replacement, '<p>Corrected</p>'))

    for (const page of [
      [parent, ...earlier],
      [parent, ...earlier, replacement],
    ]) {
      rerender(makeData(page))
      const children = result.current.commentNodes[0]!.children
      expect(children.map(child => child.post.id)).toEqual([
        ...earlier.map(post => post.id),
        reply.id,
        replacement.id,
      ])
      expect(children[earlier.length]).toMatchObject({
        html: null,
        post: { placeholder_state: 'deleted', markdown: '' },
      })
    }
  })

  it('keeps one redacted leaf through an omitted page and a stale page', () => {
    const { result, rerender } = renderThread([parent, reply])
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

  it('keeps the deleted reply between its siblings even after a stale page', () => {
    const first = makeComment('3', parent.id)
    const last = makeComment('4', parent.id)
    const original = [parent, first, reply, last]
    const { result, rerender } = renderThread(original)
    act(() => result.current.handleCommentChanged(reply.id, { kind: 'deleted' }))
    for (const page of [[parent, first, last], original, [parent, first, last]]) {
      rerender(makeData(page))
      const children = result.current.commentNodes[0]!.children
      expect(children.map(child => child.post.id)).toEqual([first.id, reply.id, last.id])
      expect(children[1]).toMatchObject({ html: null, post: { placeholder_state: 'deleted' } })
    }
  })

  it('keeps adjacent markers in display order when deleted in reverse order', () => {
    const middle = makeComment('3', parent.id)
    const end = makeComment('4', parent.id)
    const { result, rerender } = renderThread([parent, reply, middle, end])
    act(() => result.current.handleCommentChanged(end.id, { kind: 'deleted' }))
    rerender(makeData([parent, reply, middle]))
    act(() => result.current.handleCommentChanged(middle.id, { kind: 'deleted' }))
    rerender(makeData([parent, reply]))
    expect(result.current.commentNodes[0]!.children.map(node => node.post.id)).toEqual([
      reply.id,
      middle.id,
      end.id,
    ])
  })

  it('keeps a chain of omitted placeholders in its original branch', () => {
    const masked = (id: string, parentId: string): Post => ({
      ...makeComment(id, parentId),
      placeholder_state: 'deleted',
      markdown: '',
      created_by_id: null,
    })
    const outer = masked('3', parent.id)
    const inner = masked('4', outer.id)
    const leaf = makeComment('5', inner.id)
    const { result, rerender } = renderThread([parent, outer, inner, leaf, reply])
    act(() => result.current.handleCommentChanged(leaf.id, { kind: 'deleted' }))
    rerender(makeData([parent, reply]))
    expect(result.current.commentNodes).toMatchObject([
      {
        post: { id: parent.id },
        children: [
          {
            post: { id: outer.id },
            children: [
              {
                post: { id: inner.id },
                children: [{ post: { id: leaf.id, placeholder_state: 'deleted' } }],
              },
            ],
          },
          { post: { id: reply.id } },
        ],
      },
    ])
  })

  it('retains a missing placeholder parent without masking a later visible copy', () => {
    const hidden = {
      ...parent,
      placeholder_state: 'unmoderated' as const,
      markdown: '',
      created_by: null,
      created_by_id: null,
    }
    const { result, rerender } = renderThread([hidden, reply])
    act(() => result.current.handleCommentChanged(reply.id, { kind: 'deleted' }))
    rerender(makeData([]))
    expect(result.current.commentNodes).toMatchObject([
      {
        post: { id: parent.id, placeholder_state: 'unmoderated' },
        children: [{ post: { id: reply.id, placeholder_state: 'deleted' } }],
      },
    ])
    rerender(makeData([parent, reply]))
    expect(result.current.commentNodes).toMatchObject([
      {
        post: { id: parent.id, markdown: parent.markdown },
        children: [{ html: null, post: { id: reply.id, markdown: '' } }],
      },
    ])
  })
})
