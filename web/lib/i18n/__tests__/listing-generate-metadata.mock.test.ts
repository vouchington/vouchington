import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

const { mockBrowseFeedPage, mockGetResolvedUiLocale, mockTranslate } = vi.hoisted(() => ({
  mockBrowseFeedPage: vi.fn<VitestLooseMock>().mockResolvedValue(null),
  mockGetResolvedUiLocale: vi.fn<VitestLooseMock>().mockResolvedValue('en'),
  mockTranslate: (key: string) => key,
}))

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => mockTranslate,
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), async importOriginal => ({
  ...(await importOriginal()),
  getResolvedUiLocale: mockGetResolvedUiLocale,
}))

vi.mock(import('@/components/sources/browse-feed-page'), () => ({
  BrowseFeedPage: mockBrowseFeedPage,
}))

vi.mock(import('@/components/rss-feed-items/rss-feed-item-modal'), () => ({
  RssFeedItemModal: async () => null,
}))
vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/lists/add-to-list-menu-item'), () => ({
  AddToListMenuItem: () => createElement('span', { hidden: true }),
}))

vi.mock(import('@/components/shared/report-menu-item'), () => ({
  ReportMenuItem: () => createElement('span', { hidden: true }),
  ReportInlineButton: () => createElement('span', { hidden: true }),
  ReportMenuKebab: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/admin/admin-moderation-button'), () => ({
  default: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/tags/add-tag-form'), () => ({
  AddTagForm: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/shared/follow-button'), () => ({
  FollowButton: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/communities/join-button'), () => ({
  default: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: () => createElement('span', { hidden: true }),
}))
vi.mock(import('@/components/shared/markdown-code-block-highlighter'), () => ({
  highlightCodeBlocks: vi
    .fn<typeof import('@/components/shared/markdown-code-block-highlighter').highlightCodeBlocks>()
    .mockResolvedValue(undefined),
}))

import { generateMetadata as articles } from '@/app/(posts)/articles/page'
import { generateMetadata as blog } from '@/app/(posts)/blog/page'
import { generateMetadata as experiences } from '@/app/(posts)/experiences/page'
import { generateMetadata as discussions } from '@/app/(posts)/discussions/page'
import { generateMetadata as links } from '@/app/(posts)/links/page'
import { generateMetadata as posts } from '@/app/(posts)/posts/(list)/page'
import { generateMetadata as reviews } from '@/app/(posts)/reviews/page'
import { generateMetadata as stories } from '@/app/(posts)/stories/page'
import { generateMetadata as cards } from '@/app/(topics)/cards/page'
import { generateMetadata as instances } from '@/app/(topics)/instances/page'
import { generateMetadata as referralPrograms } from '@/app/(topics)/referral-programs/page'
import { generateMetadata as rewardsPrograms } from '@/app/(topics)/rewards-programs/page'
import { generateMetadata as rewardsStatuses } from '@/app/(topics)/rewards-program-statuses/page'
import { generateMetadata as spendingCategories } from '@/app/(topics)/spending-categories/page'
import { generateMetadata as topics } from '@/app/(topics)/topics/(list)/page'
import { generateMetadata as feedNews } from '@/app/feed/news/page'
import { generateMetadata as feedNewsCommunities } from '@/app/feed/news/communities/page'
import { generateMetadata as feedNewsFriends } from '@/app/feed/news/friends/page'
import { generateMetadata as feedNewsSources } from '@/app/feed/news/sources/page'
import { generateMetadata as feedNewsTopics } from '@/app/feed/news/topics/page'
import { generateMetadata as feedPodcasts } from '@/app/feed/podcasts/page'
import { generateMetadata as feedPodcastsFriends } from '@/app/feed/podcasts/friends/page'
import { generateMetadata as feedPodcastsSources } from '@/app/feed/podcasts/sources/page'
import { generateMetadata as feedPodcastsTopics } from '@/app/feed/podcasts/topics/page'
import { generateMetadata as feedPosts } from '@/app/feed/posts/page'
import { generateMetadata as feedPostsCommunities } from '@/app/feed/posts/communities/page'
import { generateMetadata as feedPostsFriends } from '@/app/feed/posts/friends/page'
import { generateMetadata as feedPostsTopics } from '@/app/feed/posts/topics/page'
import { generateMetadata as feedReferralLinks } from '@/app/feed/referral-links/page'
import { generateMetadata as feedReferralMutual } from '@/app/feed/referral-links/mutual/page'
import { generateMetadata as feedVideos } from '@/app/feed/videos/page'
import { generateMetadata as feedVideosFriends } from '@/app/feed/videos/friends/page'
import { generateMetadata as feedVideosSources } from '@/app/feed/videos/sources/page'
import { generateMetadata as feedVideosTopics } from '@/app/feed/videos/topics/page'
import ChannelsPage, { generateMetadata as channels } from '@/app/channels/page'
import { generateMetadata as communities } from '@/app/(communities)/communities/page'
import { generateMetadata as copyright } from '@/app/(public)/copyright/page'
import { generateMetadata as domains } from '@/app/(topics)/domains/(list)/page'
import NewsSourcesPage, { generateMetadata as newsSources } from '@/app/news-sources/page'
import { generateMetadata as plans } from '@/app/(public)/plans/page'
import PodcastsPage, { generateMetadata as podcasts } from '@/app/(podcasts)/podcasts/(list)/page'
import { generateMetadata as sources } from '@/app/(topics)/sources/page'
import { generateMetadata as home } from '@/app/page'
import { generateMetadata as webSearch } from '@/app/(topics)/web-search/page'

const generators = [
  articles,
  blog,
  experiences,
  discussions,
  links,
  posts,
  reviews,
  stories,
  cards,
  instances,
  referralPrograms,
  rewardsPrograms,
  rewardsStatuses,
  spendingCategories,
  topics,
  feedNews,
  feedNewsCommunities,
  feedNewsFriends,
  feedNewsSources,
  feedNewsTopics,
  feedPodcasts,
  feedPodcastsFriends,
  feedPodcastsSources,
  feedPodcastsTopics,
  feedPosts,
  feedPostsCommunities,
  feedPostsFriends,
  feedPostsTopics,
  feedReferralLinks,
  feedReferralMutual,
  feedVideos,
  feedVideosFriends,
  feedVideosSources,
  feedVideosTopics,
]

describe('listing generateMetadata', () => {
  beforeEach(() => {
    mockGetResolvedUiLocale.mockReset()
    mockGetResolvedUiLocale.mockResolvedValue('en')
  })

  it('localizes titles through getTranslations', async () => {
    const metadata = await Promise.all(generators.map(generate => generate()))
    expect(metadata).toHaveLength(generators.length)
    for (const entry of metadata) {
      expect(entry.title).toBeTruthy()
    }
  })

  it.each([
    ['channels', '/channels', channels],
    ['communities', '/communities', communities],
    ['copyright', '/copyright', copyright],
    ['domains', '/domains', domains],
    ['home', '/', home],
    ['newsSources', '/news-sources', newsSources],
    ['plans', '/plans', plans],
    ['podcasts', '/podcasts', podcasts],
    ['sources', '/sources', sources],
    ['webSearch', '/web-search', webSearch],
  ])('localizes the %s page description', async (key, path, generate) => {
    const metadata = await generate()
    expect(metadata.description).toBe(`shared.pages.descriptions.${key}`)
    expect(metadata.alternates?.canonical).toContain(path)
  })

  it.each([
    {
      key: 'shared.pages.titles.home',
      generate: home,
      uiLocale: 'es',
      expectedOgLocale: 'es_ES',
    },
    {
      key: 'shared.pages.titles.home',
      generate: home,
      uiLocale: 'fr',
      expectedOgLocale: 'fr_FR',
    },
    {
      key: 'extracted.plans.page.plans_dfe8b2f0',
      generate: plans,
      uiLocale: 'es',
      expectedOgLocale: 'es_ES',
    },
    {
      key: 'extracted.plans.page.plans_dfe8b2f0',
      generate: plans,
      uiLocale: 'pt',
      expectedOgLocale: 'pt_BR',
    },
  ])(
    'uses the translated title $key and matching $uiLocale Open Graph locale ($expectedOgLocale)',
    async ({ key, generate, uiLocale, expectedOgLocale }) => {
      mockGetResolvedUiLocale.mockResolvedValueOnce(uiLocale)
      expect(await generate()).toMatchObject({
        title: key,
        openGraph: { title: key, locale: expectedOgLocale },
      })
    },
  )

  it.each([
    ['channels', ChannelsPage],
    ['newsSources', NewsSourcesPage],
    ['podcasts', PodcastsPage],
  ])('localizes the %s structured data description', async (key, Page) => {
    await Page({ searchParams: Promise.resolve({}) })
    expect(mockBrowseFeedPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ collectionDescription: `shared.pages.descriptions.${key}` }),
    )
  })
})
