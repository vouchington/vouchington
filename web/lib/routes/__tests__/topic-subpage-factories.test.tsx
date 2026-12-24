import '@/test-helpers/i18n/mock-json-messages'
import {
  mockGetDefaultTopicSubpage,
  mockRedirect,
} from '@/test-helpers/lib/routes/topic-subpage-factories.mock-support'

import type { Metadata } from 'next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { render, screen } from '@testing-library/react'

import { createTopicLayout } from '../topic-layout-factory'

import { createTopicRootPage, createTopicPostsPage } from '../topic-subpage-factories'

import { getPosts, getTopic } from '@/lib/api/server'
import { createNoIndexMetadata } from '@/lib/seo/metadata'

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
    it('does not take the page props as the title', () => {
      const generateMetadata: (props: never) => Metadata =
        createTopicRootPage('topic').generateMetadata
      const props = { params: Promise.resolve({ id: 'nope' }) }

      generateMetadata(props as never)

      expect(createNoIndexMetadata).toHaveBeenCalledExactlyOnceWith()
    })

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

    it('opens Experiences without probing viewer-visible reports', async () => {
      const metrics = { count: { experiences: 1 } }
      vi.mocked(getTopic).mockResolvedValue({ ...baseTopicData, topic_metrics: metrics } as never)
      mockGetDefaultTopicSubpage.mockReturnValueOnce('experiences')

      await expect(RootPage({ params: Promise.resolve({ id: 'topic-1' }) })).rejects.toThrow(
        'redirect',
      )
      expect(getPosts).not.toHaveBeenCalled()
      expect(mockRedirect).toHaveBeenCalledWith('/topic/test-topic/experiences')
    })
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
