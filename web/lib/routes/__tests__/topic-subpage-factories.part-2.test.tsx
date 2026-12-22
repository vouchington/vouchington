import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/lib/routes/topic-subpage-factories.mock-support'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { render, screen } from '@testing-library/react'

import { createTopicReviewsPage, createTopicExperiencesPage } from '../topic-subpage-factories'

import { createTopicLatestPage, createTopicNewsPage } from '../topic-navigation-factories'

import { renderTopicReviewsPage } from '@/components/topics/topic-reviews-page'
import { renderTopicNewsPage } from '@/components/topics/topic-news-page'
import { getTopic } from '@/lib/api/server'

import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { createTopicSectionMetadata, createTopicSectionStructuredData } from '@/lib/seo/topic-pages'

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

  describe('createTopicReviewsPage', () => {
    const { default: ReviewsPage, generateMetadata } = createTopicReviewsPage('topic')

    it('renders TopicReviewsPage when topic allows reviews', async () => {
      const result = await ReviewsPage({
        params: Promise.resolve({ id: 'topic-1' }),
        searchParams: Promise.resolve({}),
      })
      expect(renderTopicReviewsPage).toHaveBeenCalledOnce()
      render(result)
      expect(screen.getByTestId('topic-reviews-page')).toBeInTheDocument()
    })

    it('calls notFound when reviews are not allowed', async () => {
      vi.mocked(getTopic).mockResolvedValue({
        ...baseTopicData,
        topic: { ...baseTopic, should_allow_reviews: false },
      } as never)

      await expect(
        ReviewsPage({
          params: Promise.resolve({ id: 'topic-1' }),
          searchParams: Promise.resolve({}),
        }),
      ).rejects.toThrow('notFound')
    })

    it('returns noindex metadata when reviews are not allowed', async () => {
      vi.mocked(getTopic).mockResolvedValue({
        ...baseTopicData,
        topic: { ...baseTopic, should_allow_reviews: false },
      } as never)

      const metadata = await generateMetadata({ params: Promise.resolve({ id: 'topic-1' }) })
      expect(createNoIndexMetadata).toHaveBeenCalled()
      expect(metadata).toEqual({ noIndex: true })
    })

    // noindex is applied centrally in createTopicSectionMetadata (mocked here);
    // see web/lib/seo/__tests__/topic-pages.test.ts for that coverage.

    it('returns section metadata when the topic is indexable and reviewable', async () => {
      const metadata = await generateMetadata({ params: Promise.resolve({ id: 'topic-1' }) })
      expect(createNoIndexMetadata).not.toHaveBeenCalled()
      expect(metadata).toEqual({})
    })
  })

  describe('createTopicExperiencesPage', () => {
    const { default: ExperiencesPage, generateMetadata } = createTopicExperiencesPage('topic')

    it('renders the tab with noindex below the public threshold', async () => {
      vi.mocked(getTopic).mockResolvedValue({
        ...baseTopicData,
        experiences_indexable: false,
      } as never)
      const params = Promise.resolve({ id: 'topic-1' })
      await generateMetadata({ params })
      expect(createTopicSectionMetadata).toHaveBeenCalledWith(
        baseTopic,
        'topic',
        expect.objectContaining({ path: 'experiences', noIndex: true }),
      )
      const result = await ExperiencesPage({
        params,
        searchParams: Promise.resolve({}),
      })
      render(result)
      expect(screen.getByTestId('topic-experiences-page')).toBeInTheDocument()
    })

    it('builds indexable section metadata when the topic meets the threshold', async () => {
      vi.mocked(getTopic).mockResolvedValue({
        ...baseTopicData,
        experiences_indexable: true,
      } as never)
      await generateMetadata({ params: Promise.resolve({ id: 'topic-1' }) })
      expect(createNoIndexMetadata).not.toHaveBeenCalled()
      expect(createTopicSectionMetadata).toHaveBeenCalledWith(
        baseTopic,
        'topic',
        expect.objectContaining({ path: 'experiences', noIndex: false }),
      )
    })
  })

  describe('createTopicLatestPage', () => {
    const { default: LatestPage, generateMetadata } = createTopicLatestPage('topic')

    it('renders TopicLatestPage when topic exists', async () => {
      const result = await LatestPage({
        params: Promise.resolve({ id: 'topic-1' }),
        searchParams: Promise.resolve({}),
      })
      render(result)
      expect(screen.getByTestId('topic-latest-page').getAttribute('data-pathname')).toBe(
        '/topic/topic-1/latest',
      )
      expect(createTopicSectionStructuredData).toHaveBeenCalledWith(
        expect.any(Function),
        baseTopic,
        'topic',
        { label: 'Latest', path: 'latest' },
        [],
        null,
      )
    })

    it('builds latest section metadata with the topic source feed', async () => {
      await generateMetadata({ params: Promise.resolve({ id: 'topic-1' }) })
      expect(createTopicSectionMetadata).toHaveBeenCalledWith(baseTopic, 'topic', {
        label: 'Latest',
        path: 'latest',
        rssUrl: '/rss/news?sources=test-topic',
      })
    })
  })

  describe('createTopicNewsPage', () => {
    const { default: NewsPage, generateMetadata } = createTopicNewsPage('topic')

    it('renders TopicNewsPage when topic exists', async () => {
      const result = await NewsPage({
        params: Promise.resolve({ id: 'topic-1' }),
        searchParams: Promise.resolve({}),
      })
      expect(renderTopicNewsPage).toHaveBeenCalledOnce()
      render(result)
      expect(screen.getByTestId('topic-news-page').getAttribute('data-pathname')).toBe(
        '/topic/topic-1/news',
      )
      expect(createTopicSectionStructuredData).toHaveBeenCalledWith(
        expect.any(Function),
        baseTopic,
        'topic',
        { label: 'News', path: 'news' },
        [],
        null,
      )
    })

    it('builds news section metadata with the category feed', async () => {
      await generateMetadata({ params: Promise.resolve({ id: 'topic-1' }) })
      expect(createTopicSectionMetadata).toHaveBeenCalledWith(baseTopic, 'topic', {
        label: 'News',
        path: 'news',
        rssUrl: '/rss/news?category_topic=test-topic',
      })
    })
  })
})
