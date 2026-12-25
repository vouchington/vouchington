import '@/test-helpers/i18n/mock-json-messages'
import {
  makeEmptySourceListingResponse,
  makeSourceListingFeedResponse,
  mockGetListSearchErrorMessage,
  mockGetRssFeeds,
} from '@/test-helpers/app/source-listing-page.mock-support'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/components/sources/rss-feed-list-item'), () => ({
  RssFeedListItem: ({ feed }: { feed: { title?: string | null } }) => (
    <div
      data-testid='rss-feed-list-item'
      data-pw='rss-feed-list-item'
    >
      {feed.title}
    </div>
  ),
}))

import ChannelsPage from './page'

describe('ChannelsPage', () => {
  beforeEach(() => {
    mockGetRssFeeds.mockReset()
    mockGetRssFeeds.mockResolvedValue(makeEmptySourceListingResponse())
    mockGetListSearchErrorMessage.mockReset()
    mockGetListSearchErrorMessage.mockReturnValue(null)
  })

  it('renders the page header', async () => {
    const ui = await ChannelsPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.getByText('Channels')).toBeInTheDocument()
  })

  it('calls getRssFeeds with feed_type=video', async () => {
    await ChannelsPage({ searchParams: Promise.resolve({}) })
    expect(mockGetRssFeeds).toHaveBeenCalledWith({
      searchParams: expect.objectContaining({ feed_type: 'video' }),
    })
  })

  it('shows empty state when no channels found', async () => {
    const ui = await ChannelsPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.getByText('No channels found')).toBeInTheDocument()
  })

  it('shows search error when getRssFeeds rejects with a recognisable error', async () => {
    mockGetRssFeeds.mockRejectedValue(new Error('bad request'))
    mockGetListSearchErrorMessage.mockReturnValue('Invalid search parameters')
    const ui = await ChannelsPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.getByText('Invalid search parameters')).toBeInTheDocument()
  })

  it('renders RssFeedListItem for each result when results are non-empty', async () => {
    mockGetRssFeeds.mockResolvedValue(
      makeSourceListingFeedResponse([{ title: 'Channel A' }, { title: 'Channel B' }], 'Channel'),
    )
    const ui = await ChannelsPage({ searchParams: Promise.resolve({}) })
    render(ui)
    const items = screen.getAllByTestId('rss-feed-list-item')
    expect(items).toHaveLength(2)
  })
})
