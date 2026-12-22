import '@/test-helpers/i18n/mock-json-messages'
import { captureException } from '@sentry/nextjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))

const { mockGetPostAncestors, mockGetPostDescendants, mockNotFound } = vi.hoisted(() => ({
  mockGetPostAncestors: vi.fn<VitestLooseMock>(),
  mockGetPostDescendants: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('notFound')
  }),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: mockNotFound,
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/server'), () => ({
  getPostAncestors: mockGetPostAncestors,
  getPostDescendants: mockGetPostDescendants,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(() => Promise.resolve(null)),
}))
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>(() => ({ noIndex: true })),
  createPageMetadata: vi.fn<VitestLooseMock>(() => ({})),
}))
vi.mock(import('@/lib/seo/post-schema'), () => ({
  createPostSchema: vi.fn<VitestLooseMock>(() => ({})),
}))
vi.mock(import('@/lib/seo/structured-data-breadcrumbs'), () => ({
  createBreadcrumbSchema: vi.fn<VitestLooseMock>(() => ({})),
}))
vi.mock(import('@/lib/seo/post-schema-helpers'), () => ({
  buildCommentsForSchema: vi.fn<VitestLooseMock>(() => []),
  buildInteractionStats: vi.fn<VitestLooseMock>(() => ({})),
}))
vi.mock(import('@/lib/seo/indexability'), () => ({
  isIndexableForSeo: vi.fn<VitestLooseMock>(() => true),
}))
vi.mock(import('@/lib/post-helpers'), () => ({
  getPostPath: vi.fn<VitestLooseMock>(
    (_slug: string, post: { slug?: string; id: string }) => `/${_slug}/${post.slug ?? post.id}`,
  ),
}))
vi.mock(import('@/lib/links/entity-href'), () => ({
  communityHref: vi.fn<VitestLooseMock>(
    (community: { slug: string }) => `/communities/${community.slug}`,
  ),
  userHref: vi.fn<VitestLooseMock>(
    (user: { username?: string | null; id: string }) => `/user/${user.username ?? user.id}`,
  ),
}))
vi.mock(import('@/lib/permissions/can-see-downvotes'), () => ({
  canCurrentUserSeeDownvotes: vi.fn<VitestLooseMock>(() => true),
}))
vi.mock(import('@/components/posts/post-comments'), () => ({ PostComments: () => <div /> }))
vi.mock(import('@/components/comments/comment-permalink'), () => ({
  CommentPermalink: ({ targetCommentId, ancestors }) => (
    <div data-testid='comment-permalink'>{ancestors.posts[targetCommentId]?.markdown}</div>
  ),
}))
vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)
vi.mock(
  import('@/components/ui/breadcrumb'),
  () =>
    ({
      Breadcrumbs: () => null,
    }) as unknown as typeof import('@/components/ui/breadcrumb'),
)

import { render, screen } from '@testing-library/react'
import { createCommentPermalinkPage } from '../post-comment-factories'
import { getPostAncestors, getPostDescendants } from '@/lib/api/server'
import { createPageMetadata } from '@/lib/seo/metadata'
import { createPostSchema } from '@/lib/seo/post-schema'

const basePost = {
  id: 'post-1',
  title: 'Test Review',
  slug: 'test-review',
  post_type: 'review' as const,
  markdown: 'content',
  privacy: 'public' as const,
  broadcast: 'everyone' as const,
  is_anonymous: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  created_by: { id: 'u1', username: 'user1' },
  created_by_id: 'u1',
  post_related_topics: [],
  review_topic_ratings: [],
  images: [],
}

const emptyDescendants = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  posts: {},
  posts_metrics: {},
}

describe('createCommentPermalinkPage', () => {
  const { default: CommentPage, generateMetadata } = createCommentPermalinkPage('review', 'review')

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getPostDescendants).mockResolvedValue(emptyDescendants as never)
  })

  it('calls notFound when getPostAncestors returns null', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue(null as never)
    await expect(
      CommentPage({ params: Promise.resolve({ id: 'post-1', commentId: 'c-1' }) }),
    ).rejects.toThrow('notFound')
  })

  it('calls notFound when there is no root post', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [],
    } as never)
    await expect(
      CommentPage({ params: Promise.resolve({ id: 'post-1', commentId: 'c-1' }) }),
    ).rejects.toThrow('notFound')
  })

  it('starts replies while ancestors are pending and handles an early failure even on a 404', async () => {
    const ancestors = Promise.withResolvers<Awaited<ReturnType<typeof getPostAncestors>>>()
    vi.mocked(getPostAncestors).mockReturnValueOnce(ancestors.promise)
    const reported = Promise.withResolvers<void>()
    vi.mocked(captureException).mockImplementationOnce(() => {
      reported.resolve()
      return 'event-id'
    })
    vi.mocked(getPostDescendants).mockRejectedValueOnce(new Error('offline'))
    const page = CommentPage({ params: Promise.resolve({ id: 'post-1', commentId: 'missing' }) })
    const outcome = page.catch((err: unknown) => err)
    await reported.promise
    expect(getPostDescendants).toHaveBeenCalledWith('missing')
    ancestors.resolve({
      ...emptyDescendants,
      results: [{ id: 'post-1' }],
      posts: { 'post-1': basePost },
    } as never)
    expect(await outcome).toEqual(new Error('notFound'))
    expect(captureException).toHaveBeenCalledTimes(1)
    expect(getPostDescendants).toHaveBeenCalledTimes(1)
  })

  const targetId = 'abcdefab-1234-4789-abcd-abcdefabcdef'
  it.each(['linked-comment', targetId.toUpperCase()])('resolves permalink %s', async commentId => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: basePost.id }, { id: targetId }],
      posts: {
        [basePost.id]: basePost,
        [targetId]: { ...basePost, id: targetId, post_type: 'comment', markdown: 'Linked comment' },
      },
      markdown_to_html: { [targetId]: '<p>Rendered comment</p>' },
    } as never)
    const params = Promise.resolve({ id: basePost.id, commentId })
    render(await CommentPage({ params }))
    expect(screen.getByTestId('comment-permalink')).toHaveTextContent('Linked comment')
    await generateMetadata({ params })
    const canonical = expect.objectContaining({
      path: `/review/test-review/comment/${targetId}`,
      description: 'Rendered comment',
    })
    expect(createPageMetadata).toHaveBeenCalledWith(canonical)
    expect(createPostSchema).toHaveBeenCalledWith(canonical)
  })

  it('keeps a root post ID renderable as its own target', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: basePost.id }],
      posts: { [basePost.id]: basePost },
    } as never)
    render(
      await CommentPage({ params: Promise.resolve({ id: basePost.id, commentId: basePost.id }) }),
    )
    expect(screen.getByTestId('comment-permalink')).toHaveTextContent(basePost.markdown)
  })

  it('renders CommentPermalink when ancestors exist with matching post type', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: 'post-1' }, { id: 'c-1' }],
      posts: { 'post-1': basePost, 'c-1': { ...basePost, id: 'c-1', post_type: 'comment' } },
    } as never)
    const result = await CommentPage({
      params: Promise.resolve({ id: 'post-1', commentId: 'c-1' }),
    })
    render(result)
    expect(screen.getByTestId('comment-permalink')).toBeInTheDocument()
  })

  it('passes the target comment content language to createPageMetadata', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: 'post-1' }, { id: 'c-1' }],
      posts: {
        'post-1': basePost,
        'c-1': { ...basePost, id: 'c-1', declared_language: 'fr' },
      },
    } as never)

    await generateMetadata({ params: Promise.resolve({ id: 'post-1', commentId: 'c-1' }) })

    expect(createPageMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ contentLanguage: 'fr' }),
    )
  })

  it('puts the target comment content language on comment structured data', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: 'post-1' }, { id: 'c-1' }],
      posts: {
        'post-1': { ...basePost, declared_language: 'en' },
        'c-1': { ...basePost, id: 'c-1', lingua_rs_detected_language: 'pt' },
      },
    } as never)

    const result = await CommentPage({
      params: Promise.resolve({ id: 'post-1', commentId: 'c-1' }),
    })
    render(result)

    expect(createPostSchema).toHaveBeenCalledWith(expect.objectContaining({ inLanguage: 'pt' }))
  })

  it('marks comment permalinks on archived posts as noindex', async () => {
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: 'post-1' }, { id: 'c-1' }],
      posts: {
        'post-1': { ...basePost, archived_at: '2026-09-05T00:00:00.000Z' },
        'c-1': { ...basePost, id: 'c-1' },
      },
      post_elections: {
        'post-1': { votes_count_up: 2, votes_count_down: 1 },
      },
    } as never)

    await generateMetadata({ params: Promise.resolve({ id: 'post-1', commentId: 'c-1' }) })

    expect(createPageMetadata).toHaveBeenCalledWith(expect.objectContaining({ noIndex: true }))
  })
})
