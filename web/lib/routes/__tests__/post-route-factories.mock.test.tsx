import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/lib/routes/post-route-seo.mock-support'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetPost, mockGetPostDescendants, mockNotFound, mockRedirect } = vi.hoisted(() => ({
  mockGetPost: vi.fn<VitestLooseMock>(),
  mockGetPostDescendants: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('notFound')
  }),
  mockRedirect: vi.fn<VitestLooseMock>(() => {
    throw new Error('redirect')
  }),
}))

vi.mock(import('next/navigation'), () => ({
  notFound: mockNotFound as unknown as typeof import('next/navigation').notFound,
  redirect: mockRedirect as unknown as typeof import('next/navigation').redirect,
}))
vi.mock(import('@/lib/api/server'), () => ({
  getPost: mockGetPost,
  getPostDescendants: mockGetPostDescendants,
}))
vi.mock(import('@/lib/post-helpers'), () => ({
  getPostCollectionLabel: vi.fn<VitestLooseMock>(() => 'Reviews'),
  getPostCollectionPath: vi.fn<VitestLooseMock>(() => '/reviews'),
  getPostPath: vi.fn<VitestLooseMock>(
    (_slug: string, post: { slug?: string; id: string }) => `/${_slug}/${post.slug ?? post.id}`,
  ),
  getPostSchemaKind: vi.fn<VitestLooseMock>(() => 'review'),
  getPostTitle: vi.fn<VitestLooseMock>((post: { title?: string }) => post.title ?? 'Untitled'),
  getVoteScoreNet: vi.fn<VitestLooseMock>(() => 5),
}))
vi.mock(import('@/lib/links/entity-href'), () => ({
  communityHref: vi.fn<VitestLooseMock>(
    (community: { slug: string }) => `/communities/${community.slug}`,
  ),
  createUserPathname: vi.fn<VitestLooseMock>(() => '/user/test'),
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
  PageWithAside: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='page-with-aside'>{children}</div>
  ),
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
  PostDetailTabs: ({
    commentCount,
    postId,
    postType,
  }: {
    commentCount: number
    postId: string
    postType: string
  }) => (
    <div
      data-testid='post-detail-tabs'
      data-post-id={postId}
      data-post-type={postType}
    >
      {commentCount}
    </div>
  ),
}))
vi.mock(
  import('@/components/posts/post-comments'),
  () =>
    ({
      PostComments: ({
        rootPostId,
        rootPostSlug,
        rootPostType,
      }: {
        rootPostId: string
        rootPostSlug?: string | null
        rootPostType: string
      }) => (
        <div
          data-testid='post-comments'
          data-root-post-id={rootPostId}
          data-root-post-slug={rootPostSlug ?? ''}
          data-root-post-type={rootPostType}
        />
      ),
    }) as unknown as typeof import('@/components/posts/post-comments'),
)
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
vi.mock(import('@/components/tags/manage-post-tags'), () => ({
  ManagePostTags: () => <div data-testid='manage-post-tags' />,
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
      Breadcrumbs: ({ items }: { items: Array<{ name: string; path: string }> }) => (
        <nav data-testid='breadcrumbs'>{items.map(i => `${i.name}@${i.path}`).join('|')}</nav>
      ),
    }) as unknown as typeof import('@/components/ui/breadcrumb'),
)
vi.mock(import('@/types/topics'), () => ({
  getTopicTypeSlug: vi.fn<VitestLooseMock>(() => 'topic'),
}))

import { render, screen } from '@testing-library/react'
import { createPostDetailPage } from '../post-route-factories'
import { createPostEditPage } from '../post-edit-factories'
import { getPost, getPostDescendants } from '@/lib/api/server'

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

const basePostResponse = {
  post: basePost,
  post_metrics: {
    __entity_type: 'post_metrics',
    id: 'post-1',
    count: { descendants: 1000, children: 0 },
    bookmarks: { follow: 0, save: 0 },
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  post_election: null,
  election_vote: null,
  author_aside: null,
  html: '<p>content</p>',
  bookmarks: {},
}

const emptyDescendants = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  posts: {},
  posts_metrics: {},
}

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
    it('calls notFound when post is not found', async () => {
      vi.mocked(getPost).mockResolvedValue(null)
      await expect(
        ReviewDetailPage({ params: Promise.resolve({ id: 'missing' }) }),
      ).rejects.toThrow('notFound')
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
