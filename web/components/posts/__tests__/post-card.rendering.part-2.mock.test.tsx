import {
  mockPostCardUser,
  resetPostCardRenderingDoubles,
} from '@/test-helpers/components/posts/post-card-rendering.mock-support'

import { describe, it, expect, vi, beforeEach } from 'vitest'

import { fireEvent, render, screen } from '@testing-library/react'

import { PostCard } from '../post-card'

import type { UrlEmbed } from '@/types/api-responses'
import type { Post, PostElection } from '@/types/posts'

import type { User } from '@/types/user'

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({
        currentUser: mockPostCardUser.current,
        isAuthenticated: mockPostCardUser.current !== null,
        logout: vi.fn<() => Promise<void>>(),
        setUser: vi.fn<(user: typeof mockPostCardUser.current) => void>(),
      }),
      useOptionalAuth: () =>
        mockPostCardUser.current
          ? {
              currentUser: mockPostCardUser.current,
              isAuthenticated: true,
              logout: vi.fn<() => Promise<void>>(),
              setUser: vi.fn<(user: typeof mockPostCardUser.current) => void>(),
            }
          : null,
    }) as unknown as typeof import('@/lib/auth/context'),
)

describe('PostCard', () => {
  beforeEach(() => {
    resetPostCardRenderingDoubles()
  })

  const mockPost: Post = {
    id: 'post-1',
    post_type: 'discussion',
    title: 'Test Post Title',
    markdown: 'This is a test post with some **markdown** content.',
    root_post_id: null,
    created_by_id: 'user-1',
    created_at: '2024-01-15T10:00:00Z',
    updated_at: '2024-01-15T10:00:00Z',
    deleted_at: null,
    deleted_by_id: null,
    archived_at: null,
    archived_by_id: null,
    broadcast: 'everyone',
    privacy: 'public',
    is_anonymous: false,

    community_id: null,

    clearance_status: 'approved',
  }

  const mockElection: PostElection = {
    __entity_type: 'post_election',
    id: 'election-1',
    votes_score_net: 8,
    votes_count_up: 10,
    votes_count_down: 2,
  }

  it('renders the semantic vote chooser for an authenticated viewer', () => {
    mockPostCardUser.current = { id: 'user-2' } as User
    render(
      <PostCard
        post={mockPost}
        election={mockElection}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Choose a vote' }))
    expect(screen.getByRole('radio', { name: 'Vouch' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Disavow' })).toBeInTheDocument()
  })

  it('shows raw vote counts with the signed-out voting link', () => {
    render(
      <PostCard
        post={mockPost}
        election={mockElection}
      />,
    )
    expect(document.querySelector('[data-pw="score-vote-sign-in"]')).not.toBeNull()
    expect(document.querySelector('[data-pw="vote-count-up"]')).toHaveTextContent('+10 −2')
  })

  it('sets content lang and direction on post titles using declared language before detected language', () => {
    render(
      <PostCard
        post={{
          ...mockPost,
          title: 'مرحبا بالعالم',
          declared_language: 'ar',
          lingua_rs_detected_language: 'en',
        }}
      />,
    )

    const title = screen.getByRole('heading', { level: 3, name: 'مرحبا بالعالم' })
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')
  })

  it('renders the fallback title for whitespace-only post titles', () => {
    render(
      <PostCard
        post={{
          ...mockPost,
          title: '   ',
          declared_language: 'ar',
          lingua_rs_detected_language: 'en',
        }}
      />,
    )

    const title = screen.getByRole('heading', { level: 3, name: 'Untitled Discussion' })
    expect(title).not.toHaveAttribute('lang')
    expect(title).not.toHaveAttribute('dir')
  })

  it('sets automatic direction on authored titles without known content language', () => {
    render(
      <PostCard
        post={{
          ...mockPost,
          title: 'مرحبا بالعالم',
          declared_language: null,
          lingua_rs_detected_language: null,
        }}
      />,
    )
    const title = screen.getByRole('heading', { level: 3, name: 'مرحبا بالعالم' })
    expect(title).toHaveAttribute('lang', '')
    expect(title).toHaveAttribute('dir', 'auto')
  })

  const articleLinkEmbed: UrlEmbed = {
    rss_feed_item_id: null,
    source_url: 'https://example.com/article',
    media_type: 'article',
    video_id: null,
    video_platform: null,
    player_url: null,
    player_width: null,
    player_height: null,
    enclosure_url: null,
    enclosure_type: null,
    duration_seconds: null,
    thumbnail_url: '/sideload/test-img.jpg',
    title: 'Article Title',
    description: null,
    provider_name: 'example.com',
    markdown: null,
    show_id: null,
    show_title: null,
    show_topic_slug: null,
    show_topic_type: null,
    embed_metadata: null,
    meta_tags: null,
    embed_oembed_url: null,
    embed_oembed_resolved_at: null,
  }

  describe('link post article embed layout', () => {
    it('renders article embed inside the main flex-1 column in card view', () => {
      const { container } = render(
        <PostCard
          post={{ ...mockPost, post_type: 'link', slug: 'my-link-post' }}
          linkEmbed={articleLinkEmbed}
        />,
      )

      const titleLink = container.querySelector('[data-pw="post-card-title-link"]')
      const embedCard = container.querySelector('[data-pw="link-post-article-embed-card"]')
      expect(titleLink).not.toBeNull()
      expect(embedCard).not.toBeNull()
      expect(titleLink?.closest('.flex-1')).toBe(embedCard?.parentElement)
    })

    it('omits article embed in compact view', () => {
      const { container } = render(
        <PostCard
          post={{ ...mockPost, post_type: 'link', slug: 'my-link-post' }}
          linkEmbed={articleLinkEmbed}
          view='compact'
        />,
      )

      expect(container.querySelector('[data-pw="link-post-article-embed-card"]')).toBeNull()
    })
  })

  describe('floating kebab', () => {
    it('card view: omits follower share actions when signed out', () => {
      render(<PostCard post={mockPost} />)
      expect(screen.queryByTestId('follower-share-actions')).toBeNull()
    })
    it('card view: renders follower share actions for authenticated non-owner', () => {
      mockPostCardUser.current = { id: 'user-2' } as User
      render(<PostCard post={mockPost} />)
      expect(screen.getByTestId('follower-share-actions')).toBeInTheDocument()
    })
  })
})
