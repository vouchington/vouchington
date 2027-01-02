import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import { renderToString } from 'react-dom/server'
import { getEffectiveServerFeatureFlag } from '@/lib/feature-flags/server'
import { makeAsideUser } from '@/test-helpers/aside-user'
import '@/test-helpers/i18n/mock-json-messages'
import {
  mockGetRssFeedItems,
  resetFeedPageDoubles,
} from '@/test-helpers/app/feed-page.mock-support'

import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/feature-flags/server'), () => ({
  getEffectiveServerFeatureFlag: vi.fn<VitestLooseMock>().mockResolvedValue(false),
}))

import { getCurrentUser } from '@/lib/auth/get-current-user'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import VideosPage from './page'

describe('VideosPage', () => {
  beforeEach(() => {
    resetFeedPageDoubles()
  })

  it('renders filters while the video list and PeerTube action are independently pending', async () => {
    const flag = Promise.withResolvers<boolean>()
    const items = Promise.withResolvers<Awaited<ReturnType<typeof mockGetRssFeedItems>>>()
    vi.mocked(getCurrentUser).mockResolvedValue(makeAsideUser())
    vi.mocked(getEffectiveServerFeatureFlag).mockReturnValueOnce(flag.promise)
    mockGetRssFeedItems.mockReturnValueOnce(items.promise)
    const page = await VideosPage({ searchParams: Promise.resolve({}) })
    expect(mockGetRssFeedItems).toHaveBeenCalledTimes(1)
    expect(getEffectiveServerFeatureFlag).toHaveBeenCalledWith('fediverse')
    const html = renderToString(page)
    expect(html).toContain('Videos')
    expect(html).toContain('news filters')
    expect(html).not.toContain('news-item-cluster-list')
    expect(html).not.toContain('Search PeerTube')
    flag.resolve(true)
    items.resolve(await mockGetRssFeedItems())
  })

  it('renders the page header', async () => {
    const ui = await VideosPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(createBreadcrumbSchema).toHaveBeenCalledWith(
      expect.arrayContaining([
        { nameKey: 'extracted.shared.browsePageHeader.videos_c9a96394', path: '/videos' },
      ]),
      expect.any(Function),
    )
    expect(screen.getByText('Videos')).toBeInTheDocument()
  })

  it('calls getRssFeedItems with media_type=video', async () => {
    await VideosPage({ searchParams: Promise.resolve({}) })
    expect(mockGetRssFeedItems).toHaveBeenCalledWith({
      searchParams: expect.objectContaining({ media_type: 'video', limit: 17 }),
    })
  })

  it('renders the feed view toggle', async () => {
    const ui = await VideosPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.getByText('feed view toggle')).toBeInTheDocument()
  })
})
