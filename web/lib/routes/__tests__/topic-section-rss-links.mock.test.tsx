import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetTopic } = vi.hoisted(() => ({ mockGetTopic: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/lib/api/server'), async importOriginal => ({
  ...(await importOriginal()),
  getTopic: mockGetTopic,
}))

// Only the metadata is under test.
vi.mock(import('@/components/topics/topic-posts-page'), () => ({
  renderTopicPostsPage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/topics/topic-reviews-page'), () => ({
  renderTopicReviewsPage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/topics/topic-experiences-page'), () => ({
  renderTopicExperiencesPage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/topics/topic-latest-page'), () => ({
  renderTopicLatestPage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/topics/topic-news-page'), () => ({
  renderTopicNewsPage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('../topic-root-page'), () => ({ createTopicRootPage: vi.fn<VitestLooseMock>() }))

import { createTopicLatestPage, createTopicNewsPage } from '../topic-navigation-factories'
import {
  createTopicExperiencesPage,
  createTopicPostsPage,
  createTopicReviewsPage,
} from '../topic-subpage-factories'

const topic = {
  __entity_type: 'topic',
  id: '0197c2a4-0000-7000-8000-000000000001',
  name: 'World of Hyatt',
  slug: 'world-of-hyatt',
  topic_type: 'rewards_program',
  is_noindexed: false,
  should_allow_reviews: true,
  markdown: '',
  aliases: [],
}

// The page is the only place that advertises its feed: the Cloudflare Worker cannot tell whether a
// topic exists or is indexable.
const sections = [
  ['posts', createTopicPostsPage, {}, '/rss/posts?topics=world-of-hyatt'],
  [
    'posts filtered to one type',
    createTopicPostsPage,
    { post_types: 'review' },
    '/rss/posts?topics=world-of-hyatt&post_type=review',
  ],
  ['reviews', createTopicReviewsPage, {}, '/rss/posts?topics=world-of-hyatt&post_type=review'],
  [
    'experiences',
    createTopicExperiencesPage,
    {},
    '/rss/posts?topics=world-of-hyatt&post_type=experience',
  ],
  ['latest', createTopicLatestPage, {}, '/rss/news?sources=world-of-hyatt'],
  ['news', createTopicNewsPage, {}, '/rss/news?category_topic=world-of-hyatt'],
] as const

async function readRssLink(createPage: (typeof sections)[number][1], searchParams: object) {
  const metadata = await createPage('rewards-program').generateMetadata({
    params: Promise.resolve({ id: 'world-of-hyatt' }),
    searchParams: Promise.resolve({ ...searchParams }),
  })
  return metadata.alternates?.types?.['application/rss+xml']
}

describe('topic section RSS links', () => {
  beforeEach(() => {
    mockGetTopic.mockResolvedValue({ topic, topic_categories: [], experiences_indexable: true })
  })

  it.each(sections)('advertises the feed of %s', async (_section, createPage, query, feed) => {
    expect(await readRssLink(createPage, query)).toBe(feed)
  })

  it.each(sections)(
    'leaves out the feed of %s on a noindexed topic',
    async (_section, createPage, query) => {
      mockGetTopic.mockResolvedValue({
        topic: { ...topic, is_noindexed: true },
        topic_categories: [],
      })

      expect(await readRssLink(createPage, query)).toBeUndefined()
    },
  )
})
