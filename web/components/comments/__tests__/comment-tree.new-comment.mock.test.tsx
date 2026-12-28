import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { createPost, updatePost } from '@/lib/api/client/post-mutations'
import { lockPost } from '@/lib/api/client/posts-lock'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { toClientAuthUser } from '@/lib/auth/client-auth-user'
import type { Post } from '@/types/posts'
import type { User } from '@/types/user'
import { CommentTree } from '../comment-tree'
import { useCommentTreeState } from '../use-comment-tree-state'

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

describe('reply totals across overlapping writes', () => {
  it('reconciles an approved reply when a deletion refresh overtakes its submission', () => {
    const nav = createNavMock()
    const parent = makeComment('1', 'root-1')
    const original = makeComment('2', parent.id)
    const replacement = makeComment('3', parent.id)
    const { result, rerender } = renderHook(
      data =>
        useCommentTreeState({ currentUserId: 'user-1', data, isAdmin: true, rootPostId: 'root-1' }),
      { initialProps: makeData([parent, original]) },
    )
    act(() => result.current.handleCommentChanged(original.id, { kind: 'deleted' }))
    const submit = result.current.handleCommentAdded
    rerender(makeData([parent]))
    nav.refresh.mockClear()
    act(() => submit(parent.id, replacement, '<p>Corrected</p>'))
    expect(nav.refresh).toHaveBeenCalledTimes(1)
    rerender(makeData([parent, replacement]))
    expect(
      result.current.commentNodes[0]!.children.filter(node => node.post.id === replacement.id),
    ).toHaveLength(1)
  })
})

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

  it('keeps the latest edit when an older preview arrives last', async () => {
    const older = Promise.withResolvers<{ html: string }>()
    // Each response is its own object, as from the API.
    vi.mocked(updatePost).mockImplementation(async () => ({ post: { ...posted } }))
    vi.mocked(previewMarkdown)
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce({ html: '<p>Third text</p>' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('<p>Third text</p>')).toBeVisible()

    await act(async () => older.resolve({ html: '<p>Second text</p>' }))
    expect(screen.getByText('<p>Third text</p>')).toBeVisible()
  })

  it('keeps an unsaved edit of a reply when the comment above it is locked', async () => {
    vi.mocked(createPost).mockResolvedValue({
      post: { ...posted, id: 'new-2', parent_post_id: 'new-1' },
    })
    fireEvent.click(screen.getByTestId('comment-reply-button'))
    const replyBox = screen.getAllByRole('textbox').at(-1)!
    fireEvent.change(replyBox, { target: { value: 'A reply' } })
    await act(async () => {
      fireEvent.submit(replyBox.closest('form')!)
    })
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' }).at(-1)!)
    fireEvent.change(screen.getAllByRole('textbox').at(-1)!, { target: { value: 'Unsaved draft' } })

    fireEvent.click(screen.getByRole('button', { name: 'Lock' }))
    expect(await screen.findByRole('button', { name: 'Unlock' })).toBeVisible()
    expect(screen.getByDisplayValue('Unsaved draft')).toBeVisible()
  })
})

describe('CommentTree when a refresh changes a lock', () => {
  it('applies the new lock state', () => {
    const served = makeComment('served-1', 'root-1', 'alice')
    const tree = (comment: Post) => (
      <AuthProvider initialUser={toClientAuthUser({ id: 'user-1' } as User)}>
        <CommentTree
          data={makeData([comment])}
          rootPostId='root-1'
          rootPostType='discussion'
          rootLockedAt={null}
          isAdmin={false}
          hideDownCount={false}
        />
      </AuthProvider>
    )
    const { rerender } = render(tree(served))
    expect(screen.getByTestId('comment-reply-button')).toBeVisible()

    rerender(tree({ ...served, locked_at: '2026-06-01T00:00:00Z' }))
    expect(screen.queryByTestId('comment-reply-button')).not.toBeInTheDocument()

    rerender(tree(served))
    expect(screen.getByTestId('comment-reply-button')).toBeVisible()
  })
})

describe('useCommentTreeState with a slow preview of a new comment', () => {
  it('keeps the text of an edit saved before the preview arrives', async () => {
    const late = Promise.withResolvers<{ html: string }>()
    vi.mocked(previewMarkdown).mockReturnValueOnce(late.promise)
    const { result } = renderHook(() =>
      useCommentTreeState({
        currentUserId: 'user-1',
        data: makeData([]),
        isAdmin: false,
        rootPostId: 'root-1',
      }),
    )
    act(() => result.current.handleCommentAdded('root-1', { ...posted, markdown: 'First text' }))
    vi.mocked(previewMarkdown).mockResolvedValueOnce({ html: '<p>Second text</p>' })
    const edited = { ...posted, markdown: 'Second text' }
    await act(async () =>
      result.current.handleCommentChanged('new-1', { kind: 'edited', post: edited }),
    )

    await act(async () => late.resolve({ html: '<p>First text</p>' }))
    expect(result.current.commentNodes[0]!.html).toBe('<p>Second text</p>')
  })
})
