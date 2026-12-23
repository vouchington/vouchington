import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import type { ReferralLinksFeedRouteConfig } from '@/lib/feed-route-configs'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FeedReferralLinksListPage } from '../feed-referral-links-list-page'
import { feedRouteConfigData } from '@/lib/feed-route-config-data'
import { ApiError } from '@vouchington/api-client'
import type { ReferralLinkFeedResponse } from '@/types/api-responses'

// Resolve the server section before mounting its client children in jsdom.
vi.mock(import('@/components/shared/stream-section'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    renderStreamedSection: <T,>(...args: Parameters<typeof actual.renderStreamedSection<T>>) =>
      actual.renderStreamedSection(false, args[1], args[2], args[3]),
  }
})

const { mockGetReferralLinksFeed } = vi.hoisted(() => ({
  mockGetReferralLinksFeed: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/feeds'), () => ({
  getReferralLinksFeed: mockGetReferralLinksFeed,
}))

vi.mock(import('../feed-top-section'), () => ({
  FeedTopSection: () => <div>feed top section</div>,
}))

vi.mock(import('../referral-link-feed-card'), () => ({
  ReferralLinkFeedCard: () => <div>feed list</div>,
}))

vi.mock(import('@/components/shared/list-search-error'), () => ({
  ListSearchError: ({ message }: { message: string }) => <div>{message}</div>,
}))

const feedResponse: ReferralLinkFeedResponse = {
  results: [],
  users: {},
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}

describe('FeedReferralLinksListPage', () => {
  beforeEach(() => {
    mockGetReferralLinksFeed.mockReset()
    mockGetReferralLinksFeed.mockResolvedValue(feedResponse)
  })

  it('renders feed top section and empty state when there are no results', async () => {
    const ui = await FeedReferralLinksListPage({
      config: feedRouteConfigData['referral-links'],
    })

    render(ui)

    expect(screen.getByText('feed top section')).toBeInTheDocument()
    expect(screen.getByText('No referral links yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /find friends/i })).toHaveAttribute(
      'href',
      '/my/friend-recommendations',
    )
    expect(screen.getByRole('link', { name: /share your links/i })).toHaveAttribute(
      'href',
      '/my/referral-links',
    )
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument()
    expect(mockGetReferralLinksFeed).toHaveBeenCalledTimes(1)
  })

  it('renders feed list when results are present', async () => {
    const responseWithResults: ReferralLinkFeedResponse = {
      results: [
        {
          id: 'item-1',
          user_id: 'user-1',
          referral_program_id: 'prog-1',
          referral_program_name: 'Chase',
          referral_program_slug: 'chase',
          url: 'https://example.com/ref',
          label: null,
        },
      ],
      users: {
        'user-1': {
          id: 'user-1',
          username: 'alice',
          display_name: 'Alice',
          profile_image_id: null,
        },
      },
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
    mockGetReferralLinksFeed.mockResolvedValue(responseWithResults)

    const ui = await FeedReferralLinksListPage({
      config: feedRouteConfigData['referral-links'],
    })

    render(ui)

    expect(screen.getByText('feed list')).toBeInTheDocument()
  })

  it('shows list search error when API returns an error', async () => {
    mockGetReferralLinksFeed.mockRejectedValue(new ApiError('bad request', 400))

    const ui = await FeedReferralLinksListPage({
      config: feedRouteConfigData['referral-links'],
    })

    render(ui)

    expect(screen.getByText('bad request')).toBeInTheDocument()
  })

  it('passes correct feedType from mutual config', async () => {
    await FeedReferralLinksListPage({
      config: feedRouteConfigData['referral-links/mutual'],
    })

    expect(mockGetReferralLinksFeed).toHaveBeenCalledWith('mutual_follows', {
      searchParams: { limit: 25 },
    })
  })
})

describe('read ordering', () => {
  it('starts the referral link feed read before translations resolve', async () => {
    await renderWhileTranslationsPend(mockGetReferralLinksFeed, () =>
      FeedReferralLinksListPage({
        config: { feedType: 'any' } as unknown as ReferralLinksFeedRouteConfig,
      }),
    )

    expect(mockGetReferralLinksFeed).toHaveBeenCalled()
  })
})
