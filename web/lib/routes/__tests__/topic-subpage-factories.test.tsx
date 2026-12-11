import '@/test-helpers/i18n/mock-json-messages'
import {
  mockGetDefaultTopicSubpage,
  mockRedirect,
} from '@/test-helpers/lib/routes/topic-subpage-factories.mock-support'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { render, screen } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'

import { createTopicLayout } from '../topic-layout-factory'

import { createTopicRootPage, createTopicPostsPage } from '../topic-subpage-factories'

import { getPosts, getTopic } from '@/lib/api/server'

const baseTopic = {
  __entity_type: 'topic' as const,
  id: 'topic-1',
  name: 'Test Topic',
  slug: 'test-topic',
  topic_type: 'topic' as const,
  is_noindexed: false,
  should_allow_reviews: true,
  markdown: '',
  aliases: [],
  created_at: '2026-01-01T00:00:00.000Z',
  hostname_id: null,
  hostname: null,
  logo_image_id: null,
  hero_image_id: null,
  rewards_program_id: null,
  referral_program_id: null,
  created_by: { id: 'u1', display_name: null, display_name_url_id: null },
  updated_by: { id: 'u1', display_name: null, display_name_url_id: null },
}

const baseTopicData = {
  topic: baseTopic,
  topic_metrics: null,
  topic_categories: [],
  html: null,
  topic_content_update: null,
}

describe('topic factory functions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getTopic).mockResolvedValue(baseTopicData as never)
  })

  describe('createTopicLayout', () => {
    it('renders TopicRouteLayout with the closed-over topicType', async () => {
      const Layout = createTopicLayout('topic')
      const result = await Layout({
        params: Promise.resolve({ id: 'topic-1' }),
        children: <span data-pw='child' />,
      })
      render(result)
      expect(screen.getByTestId('child')).toBeInTheDocument()
    })
  })

  describe('createTopicRootPage', () => {
    const { default: RootPage } = createTopicRootPage('topic')

    it('redirects to default subpage when topic is found', async () => {
      mockGetDefaultTopicSubpage.mockReturnValue('posts')

      await expect(RootPage({ params: Promise.resolve({ id: 'topic-1' }) })).rejects.toThrow(
        'redirect',
      )
      expect(mockRedirect).toHaveBeenCalledWith('/topic/test-topic/posts')
    })

    it('calls notFound when topic is not found', async () => {
      vi.mocked(getTopic).mockResolvedValue(null)

      await expect(RootPage({ params: Promise.resolve({ id: 'missing' }) })).rejects.toThrow(
        'notFound',
      )
    })

    it('opens Experiences when the report probe returns a list search error', async () => {
      const metrics = { count: { experiences: 1 }, viewer_count: { experiences: 1 } }
      vi.mocked(getTopic).mockResolvedValue({ ...baseTopicData, topic_metrics: metrics } as never)
      mockGetDefaultTopicSubpage.mockReturnValueOnce('experiences')
      vi.mocked(getPosts).mockRejectedValueOnce(new ApiError('Unprocessable Entity', 422))

      await expect(RootPage({ params: Promise.resolve({ id: 'topic-1' }) })).rejects.toThrow(
        'redirect',
      )
      expect(mockRedirect).toHaveBeenCalledWith('/topic/test-topic/experiences')
    })

    it.each([
      { endCursor: null, destination: 'posts' },
      { endCursor: 'next-reports', destination: 'experiences' },
    ])(
      'chooses $destination when the first visible report page is empty',
      async ({ endCursor, destination }) => {
        const metrics = {
          count: { experiences: 1, discussions: 1 },
          viewer_count: { experiences: 1, discussions: 1 },
        }
        vi.mocked(getTopic).mockResolvedValue({ ...baseTopicData, topic_metrics: metrics } as never)
        mockGetDefaultTopicSubpage.mockReturnValue('posts').mockReturnValueOnce('experiences')
        vi.mocked(getPosts).mockResolvedValueOnce({
          results: [],
          page_info: {
            has_next_page: endCursor !== null,
            end_cursor: endCursor,
            start_cursor: null,
          },
          posts: {},
          posts_metrics: {},
          markdown_to_html: {},
        })

        await expect(RootPage({ params: Promise.resolve({ id: 'topic-1' }) })).rejects.toThrow(
          'redirect',
        )
        expect(getPosts).toHaveBeenCalledWith({
          searchParams: {
            experience_topic: 'topic-1',
            post_types: 'experience',
            sort: 'new',
            limit: 25,
          },
        })
        expect(mockRedirect).toHaveBeenCalledWith(`/topic/test-topic/${destination}`)
      },
    )
  })

  describe('createTopicPostsPage', () => {
    const { default: PostsPage } = createTopicPostsPage('topic')

    it('renders TopicPostsPage when topic exists', async () => {
      const result = await PostsPage({
        params: Promise.resolve({ id: 'topic-1' }),
        searchParams: Promise.resolve({}),
      })
      render(result)
      expect(screen.getByTestId('topic-posts-page')).toBeInTheDocument()
    })

    it('calls notFound when topic is not found', async () => {
      vi.mocked(getTopic).mockResolvedValue(null)

      await expect(
        PostsPage({
          params: Promise.resolve({ id: 'missing' }),
          searchParams: Promise.resolve({}),
        }),
      ).rejects.toThrow('notFound')
    })
  })
})
