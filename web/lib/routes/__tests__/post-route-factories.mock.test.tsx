import {
  basePost,
  basePostResponse,
  emptyDescendants,
} from '@/test-helpers/lib/routes/post-detail-fixtures'
import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/lib/routes/post-route-seo.mock-support'
import { captureException } from '@sentry/nextjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/components/tags/manage-post-tags'), () => ({ ManagePostTags: () => <div /> }))
vi.mock(import('next/navigation'), () => ({
  notFound: () => {
    throw new Error('notFound')
  },
  redirect: () => {
    throw new Error('redirect')
  },
}))
vi.mock(import('@/lib/api/server'), () => ({
  getPost: vi.fn<VitestLooseMock>(),
  getPostDescendants: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/post-helpers'), () => ({
  getPostCollectionPath: vi.fn<VitestLooseMock>(() => '/reviews'),
  getPostPath: vi.fn<VitestLooseMock>(
    (_slug: string, post: { slug?: string; id: string }) => `/${_slug}/${post.slug ?? post.id}`,
  ),
  getPostSchemaKind: vi.fn<VitestLooseMock>(() => 'review'),
}))
vi.mock(import('@/lib/links/entity-href'), () => ({
  communityHref: vi.fn<VitestLooseMock>(
    (community: { slug: string }) => `/communities/${community.slug}`,
  ),
  topicHref: vi.fn<VitestLooseMock>(
    (topic: { topic_type: string; slug?: string; id: string }) =>
      `/${topic.topic_type}/${topic.slug ?? topic.id}`,
  ),
  userHref: vi.fn<VitestLooseMock>(() => '/user/test'),
}))
vi.mock(import('@/lib/permissions/can-see-downvotes'), () => ({
  canCurrentUserSeeDownvotes: vi.fn<VitestLooseMock>(() => true),
}))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock(
  import('@/components/posts/post-detail-aside'),
  () =>
    ({
      PostDetailAside: () => null,
    }) as unknown as typeof import('@/components/posts/post-detail-aside'),
)
vi.mock(
  import('@/components/posts/post-detail'),
  () =>
    ({
      PostDetail: ({ community }: { community?: { name: string } | null }) => (
        <div
          data-testid='post-detail'
          data-community-name={community?.name ?? ''}
        />
      ),
    }) as unknown as typeof import('@/components/posts/post-detail'),
)
vi.mock(import('@/components/posts/post-detail-tabs'), () => ({
  PostDetailTabs: ({ commentCount, postId, postType }) => (
    <div
      data-testid='post-detail-tabs'
      data-post-id={postId}
      data-post-type={postType}
      data-comments={commentCount === null ? 'none' : 'shown'}
    >
      {commentCount}
    </div>
  ),
}))
vi.mock(import('@/components/posts/post-comments'), () => ({
  PostComments: ({ rootPostId, rootPostSlug, rootPostType }) => (
    <div
      data-testid='post-comments'
      data-root-post-id={rootPostId}
      data-root-post-slug={rootPostSlug ?? ''}
      data-root-post-type={rootPostType}
    />
  ),
}))
vi.mock(
  import('@/components/posts/review-referral-programs'),
  () =>
    ({
      ReviewReferralPrograms: () => null,
    }) as unknown as typeof import('@/components/posts/review-referral-programs'),
)
vi.mock(
  import('@/components/disputes/review-dispute-entry'),
  () =>
    ({
      ReviewDisputeEntry: () => <div data-testid='review-dispute-entry' />,
    }) as unknown as typeof import('@/components/disputes/review-dispute-entry'),
)
vi.mock(
  import('@/components/posts/edit-post-page'),
  () =>
    ({
      EditPostPage: ({ id, postType, title }: { id: string; postType: string; title: string }) => (
        <div
          data-testid='edit-post-page'
          data-id={id}
          data-post-type={postType}
        >
          {title}
        </div>
      ),
    }) as unknown as typeof import('@/components/posts/edit-post-page'),
)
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
      Breadcrumbs: ({ items }: { items: Array<{ name: string; path: string }> }) => (
        <nav data-testid='breadcrumbs'>{items.map(i => `${i.name}@${i.path}`).join('|')}</nav>
      ),
    }) as unknown as typeof import('@/components/ui/breadcrumb'),
)
import { renderToReadableStream } from 'react-dom/server.node'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getPostSchemaKind } from '@/lib/post-helpers'
import { createPostSchema } from '@/lib/seo/post-schema'
import { buildCommentsForSchema } from '@/lib/seo/post-schema-helpers'
import { render, screen } from '@testing-library/react'
import { createPostDetailPage } from '../post-route-factories'
import { createPostEditPage } from '../post-edit-factories'
import { getPost, getPostDescendants } from '@/lib/api/server'

describe('post factory functions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getPost).mockResolvedValue(basePostResponse as never)
    vi.mocked(getPostDescendants).mockResolvedValue(emptyDescendants as never)
  })

  describe('createPostDetailPage', () => {
    const { default: ReviewDetailPage } = createPostDetailPage('review', 'review')
    it('renders PostDetail when post exists and type matches', async () => {
      const result = await ReviewDetailPage({ params: Promise.resolve({ id: 'post-1' }) })
      render(result)
      expect(screen.getByTestId('post-detail')).toBeInTheDocument()
      expect(screen.getByTestId('post-detail-tabs')).toHaveTextContent('1000')
    })
    it('asks for no comments on a post its community has not published', async () => {
      vi.mocked(getCurrentUser).mockResolvedValueOnce({ id: 'author', roles: [] } as never)
      vi.mocked(getPost).mockResolvedValueOnce({
        ...basePostResponse,
        community_review_state: 'automod_held',
      } as never)
      render(await ReviewDetailPage({ params: Promise.resolve({ id: 'post-1' }) }))
      expect(screen.getByTestId('post-detail')).toBeInTheDocument()
      expect(screen.getByTestId('post-detail-tabs')).toHaveAttribute('data-comments', 'none')
      expect(getPostDescendants).not.toHaveBeenCalled()
    })
    it('streams the signed-in post while the comments request is pending', async () => {
      vi.mocked(getCurrentUser).mockResolvedValueOnce({ id: 'viewer', roles: [] } as never)
      const pending = Promise.withResolvers<Awaited<ReturnType<typeof getPostDescendants>>>()
      vi.mocked(getPostDescendants).mockReturnValueOnce(pending.promise)
      const page = await ReviewDetailPage({ params: Promise.resolve({ id: 'post-1' }) })
      const stream = await renderToReadableStream(page)
      const reader = stream.getReader()
      const first = await reader.read()
      const html = new TextDecoder().decode(first.value)
      expect(html).toContain('data-testid="post-detail"')
      expect(html).toContain('data-pw="skeleton"')
      expect(getPostDescendants).toHaveBeenCalledTimes(1)
      expect(buildCommentsForSchema).not.toHaveBeenCalled()
      pending.resolve(emptyDescendants as never)
      await stream.allReady
      expect(new TextDecoder().decode((await reader.read()).value)).toContain(
        'data-testid="post-comments"',
      )
    })
    it('starts comments while the viewer is pending and reports an early failure once', async () => {
      const viewer = Promise.withResolvers<Awaited<ReturnType<typeof getCurrentUser>>>()
      vi.mocked(getCurrentUser).mockReturnValueOnce(viewer.promise)
      const reported = Promise.withResolvers<void>()
      vi.mocked(captureException).mockImplementationOnce(() => {
        reported.resolve()
        return 'event-id'
      })
      vi.mocked(getPostDescendants).mockRejectedValueOnce(new Error('offline'))
      const page = ReviewDetailPage({ params: Promise.resolve({ id: 'post-1' }) })
      await reported.promise
      expect(getPostDescendants).toHaveBeenCalledWith('post-1')
      viewer.resolve({ id: 'viewer', roles: [] } as never)
      const stream = await renderToReadableStream(await page)
      await stream.allReady
      expect(captureException).toHaveBeenCalledTimes(1)
      expect(getPostDescendants).toHaveBeenCalledTimes(1)
      const html = await new Response(stream).text()
      expect(html).toContain('data-testid="post-detail"')
      expect(html).toContain('role="alert"')
      expect(html).toContain('Something went wrong')
    })
    it('waits for anonymous comments and passes them to the post JSON-LD', async () => {
      vi.mocked(getPostSchemaKind).mockReturnValueOnce('discussion')
      const pending = Promise.withResolvers<Awaited<ReturnType<typeof getPostDescendants>>>()
      const started = Promise.withResolvers<void>()
      vi.mocked(getPostDescendants).mockImplementationOnce(() => {
        started.resolve()
        return pending.promise
      })
      const comments = [{ text: 'First reply', datePublished: '2026-01-01' }]
      vi.mocked(buildCommentsForSchema).mockReturnValueOnce(comments)
      const page = ReviewDetailPage({ params: Promise.resolve({ id: 'post-1' }) })
      await started.promise
      expect(createPostSchema).not.toHaveBeenCalled()
      pending.resolve(emptyDescendants as never)
      render(await page)
      expect(buildCommentsForSchema).toHaveBeenCalledWith(emptyDescendants)
      expect(createPostSchema).toHaveBeenCalledWith(expect.objectContaining({ comments }))
      expect(getPostDescendants).toHaveBeenCalledTimes(1)
    })
    it('calls notFound when post is not found', async () => {
      vi.mocked(getPost).mockResolvedValue(null)
      await expect(
        ReviewDetailPage({ params: Promise.resolve({ id: 'missing' }) }),
      ).rejects.toThrow('notFound')
      expect(getPostDescendants).not.toHaveBeenCalled()
    })
    it('calls notFound when post type does not match the closed-over type', async () => {
      vi.mocked(getPost).mockResolvedValue({
        ...basePostResponse,
        post: { ...basePost, post_type: 'discussion' },
      } as never)
      await expect(ReviewDetailPage({ params: Promise.resolve({ id: 'post-1' }) })).rejects.toThrow(
        'notFound',
      )
    })
    it('passes post slug to PostDetailTabs and threads rootPostSlug to PostComments while keeping rootPostId as UUID', async () => {
      const uuid = '11111111-1111-4111-8111-111111111111'
      vi.mocked(getPost).mockResolvedValue({
        ...basePostResponse,
        post: { ...basePost, id: uuid, slug: 'test-review-slug', post_type: 'discussion' },
      } as never)
      const { default: DiscussionDetailPage } = createPostDetailPage('discussion', 'discussion')
      const result = await DiscussionDetailPage({ params: Promise.resolve({ id: uuid }) })
      render(result)

      const tabs = screen.getByTestId('post-detail-tabs')
      expect(tabs).toHaveAttribute('data-post-id', 'test-review-slug')
      expect(tabs).toHaveAttribute('data-post-type', 'discussion')

      const comments = screen.getByTestId('post-comments')
      expect(comments).toHaveAttribute('data-root-post-id', uuid)
      expect(comments).toHaveAttribute('data-root-post-slug', 'test-review-slug')
      expect(comments).toHaveAttribute('data-root-post-type', 'discussion')
    })
    it('falls back to post.id for PostDetailTabs when slug is missing', async () => {
      const uuid = '22222222-2222-4222-8222-222222222222'
      vi.mocked(getPost).mockResolvedValue({
        ...basePostResponse,
        post: { ...basePost, id: uuid, slug: undefined },
      } as never)
      const result = await ReviewDetailPage({ params: Promise.resolve({ id: uuid }) })
      render(result)

      expect(screen.getByTestId('post-detail-tabs')).toHaveAttribute('data-post-id', uuid)
      expect(screen.getByTestId('post-comments')).toHaveAttribute('data-root-post-id', uuid)
    })
  })

  describe('createPostEditPage', () => {
    const { default: EditPage, generateMetadata } = createPostEditPage('review', 'review')

    it('renders EditPostPage with correct postType and title', async () => {
      const result = await EditPage({ params: Promise.resolve({ id: 'post-1' }) })
      render(result)
      const el = screen.getByTestId('edit-post-page')
      expect(el.getAttribute('data-post-type')).toBe('review')
      expect(el.getAttribute('data-id')).toBe('post-1')
      expect(el.textContent).toBe('Edit Review')
    })
    it('returns noindex metadata with the edit title', async () => {
      const metadata = await generateMetadata()
      expect(metadata).toEqual({ noIndex: true })
    })
    it('throws when called with a non-editable post type', () => {
      expect(() => createPostEditPage('story', 'story')).toThrow(
        'createPostEditPage called with non-editable post type',
      )
    })
  })
})
