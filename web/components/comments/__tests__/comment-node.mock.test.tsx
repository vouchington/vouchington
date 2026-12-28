import { recordScoreVote } from '@/test-helpers/components/comments/comment-node.mock-support'
import {
  createCommentNodeProps,
  makeCommentNode,
  makeCommentPost,
} from '@/test-helpers/components/comments/comment-node-fixtures'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fireEvent, render, screen } from '@testing-library/react'

import { CommentNode } from '../comment-node'

const makePost = makeCommentPost
const makeNode = makeCommentNode
const defaultProps = createCommentNodeProps()

const mockUseAuth = vi.hoisted(() =>
  vi.fn<() => { currentUser: { id: string } | null; isAuthenticated: boolean }>(() => ({
    currentUser: null,
    isAuthenticated: false,
  })),
)
vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: mockUseAuth,
    }) as unknown as typeof import('@/lib/auth/context'),
)

vi.mock(
  import('../comment-reply-form'),
  () =>
    ({
      CommentReplyForm: ({ rootId, parentId }: { rootId: string; parentId: string }) => (
        <div
          data-pw='mock-reply-form'
          data-root-id={rootId}
          data-parent-id={parentId}
        />
      ),
    }) as unknown as typeof import('../comment-reply-form'),
)

describe('CommentNode', () => {
  beforeEach(() => {
    recordScoreVote.mockClear()
  })

  afterEach(() => {
    mockUseAuth.mockReset()
  })

  it('derives recursive child authentication from auth context', () => {
    mockUseAuth.mockReturnValue({ currentUser: { id: 'viewer-1' }, isAuthenticated: true })
    const child = makeNode(
      makePost({ id: 'c2', parent_post_id: 'c1', created_by_id: 'user-2', slug: 'c2' }),
    )
    render(
      <CommentNode
        {...defaultProps}
        node={makeNode(makePost(), { children: [child] })}
      />,
    )

    const saves = [...document.querySelectorAll('[data-pw="comment-save-button"]')]
    expect(saves).toHaveLength(2)
    // The save shortcut finds a comment's own button through its row.
    expect(new Set(saves.map(save => save.closest('[data-shortcut-row]'))).size).toBe(2)
  })

  it('renders username as a UserLink to /user/:username/comments for logged-in author', () => {
    const post = makePost()
    render(
      <CommentNode
        {...defaultProps}
        node={makeNode(post)}
      />,
    )

    const links = screen.getAllByTestId('user-link')
    const usernameLink = links.find(el => el.textContent === 'alice')
    expect(usernameLink?.getAttribute('href')).toContain('/user/alice')
    expect(usernameLink?.getAttribute('href')).toContain('comments')
  })

  it('renders plain span for anonymous author (no link)', () => {
    const post = makePost({ is_anonymous: true, created_by: null })
    render(
      <CommentNode
        {...defaultProps}
        node={makeNode(post)}
      />,
    )

    expect(screen.queryByTestId('user-link')).toBeNull()
    expect(screen.getByText('Anonymous')).toBeInTheDocument()
  })

  it('explains why an open reply can only be copied after its parent is removed', () => {
    const post = makePost({ placeholder_state: 'deleted' })
    render(
      <CommentNode
        {...defaultProps}
        replyToId={post.id}
        node={makeNode(post)}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This comment is no longer available. You can copy your draft, but you can’t post a reply.',
    )
  })

  it('renders plain span [deleted] for deleted comment (no link)', () => {
    const post = makePost({ deleted_at: '2024-01-02T00:00:00Z' })
    render(
      <CommentNode
        {...defaultProps}
        node={makeNode(post)}
      />,
    )

    expect(screen.queryByTestId('user-link')).toBeNull()
    // [deleted] appears in both the header span and the body paragraph
    const deletedEls = screen.getAllByText('[deleted]')
    expect(deletedEls.length).toBeGreaterThan(0)
  })

  it('clicking the metadata row calls onToggleCollapse exactly once', () => {
    const onToggleCollapse = vi.fn<VitestLooseMock>()
    const post = makePost()
    render(
      <CommentNode
        {...defaultProps}
        node={makeNode(post)}
        onToggleCollapse={onToggleCollapse}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Collapse comment metadata row' }))

    expect(onToggleCollapse).toHaveBeenCalledTimes(1)
    expect(onToggleCollapse).toHaveBeenCalledWith('c1')
  })

  it('does not toggle collapse when the author link is clicked', () => {
    const onToggleCollapse = vi.fn<VitestLooseMock>()
    const post = makePost()
    render(
      <CommentNode
        {...defaultProps}
        node={makeNode(post)}
        onToggleCollapse={onToggleCollapse}
      />,
    )

    const usernameLink = screen.getAllByTestId('user-link').find(el => el.textContent === 'alice')
    expect(usernameLink).toBeDefined()

    fireEvent.click(usernameLink!)

    expect(onToggleCollapse).not.toHaveBeenCalled()
  })

  it('uses rootPostSlug in comment permalinks for parent, nested child, and max-depth links while keeping rootPostId UUID', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    const child = makeNode(
      makePost({ id: 'c2', parent_post_id: 'c1', created_by_id: 'user-2', slug: 'c2' }),
    )
    const { container } = render(
      <CommentNode
        {...defaultProps}
        rootPostId={uuid}
        rootPostSlug='my-post-slug'
        rootPostType='discussion'
        replyToId='c1'
        node={makeNode(makePost({ id: 'c1' }), { children: [child] })}
      />,
    )

    const permalinkLinks = Array.from(container.querySelectorAll('a[href*="/comment/"]')).map(el =>
      el.getAttribute('href'),
    )
    expect(permalinkLinks.length).toBeGreaterThanOrEqual(4)
    expect(permalinkLinks).toContain('/discussion/my-post-slug/comment/c1')
    expect(permalinkLinks).toContain('/discussion/my-post-slug/comment/c2')
    for (const href of permalinkLinks) {
      expect(href).not.toContain(uuid)
    }

    const replyForm = container.querySelector('[data-pw="mock-reply-form"]')
    expect(replyForm).toHaveAttribute('data-root-id', uuid)
    expect(replyForm).toHaveAttribute('data-parent-id', 'c1')
  })

  it('uses rootPostSlug for the max-depth see-more-replies link', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    const child = makeNode(makePost({ id: 'c2', parent_post_id: 'c1' }))
    render(
      <CommentNode
        {...defaultProps}
        depth={5}
        rootPostId={uuid}
        rootPostSlug='my-post-slug'
        rootPostType='review'
        node={makeNode(makePost({ id: 'c1' }), { children: [child] })}
      />,
    )

    const seeMore = screen.getByRole('link', { name: 'See 1 more reply' })
    expect(seeMore).toHaveAttribute('href', '/review/my-post-slug/comment/c1')
  })

  it('falls back to rootPostId in comment permalinks when rootPostSlug is not provided', () => {
    const { container } = render(
      <CommentNode
        {...defaultProps}
        rootPostId='root-uuid-1'
        rootPostType='link'
        node={makeNode(makePost({ id: 'c1' }))}
      />,
    )

    const permalinkLinks = Array.from(container.querySelectorAll('a[href*="/comment/"]')).map(el =>
      el.getAttribute('href'),
    )
    expect(permalinkLinks).toContain('/link/root-uuid-1/comment/c1')
  })
})
