import '@/test-helpers/components/shared/server-boundaries.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { getPlatformStats } from '@/lib/api/server/platform-stats'
import { getTrendingTopics } from '@/lib/api/server/trending-topics'
import { getTrendingCommunities } from '@/lib/api/server/trending-communities'
import { getTrendingReferralPrograms } from '@/lib/api/server/trending-referral-programs'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { redirect } from 'next/navigation'
import Home from './page'

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  redirect: vi.fn<typeof redirect>(() => {
    throw new Error('redirected')
  }),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue(null),
}))

vi.mock(import('@/lib/api/server/rss-feeds'), () => ({
  getRssFeeds: vi.fn<VitestLooseMock>().mockResolvedValue({
    results: [],
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  }),
}))

vi.mock(import('@/lib/api/server/platform-stats'), () => ({
  getPlatformStats: vi.fn<VitestLooseMock>().mockResolvedValue({
    topic_count: 467,
    rss_feed_count: 102,
    post_count: 50,
    review_count: 20,
    experience_count: 15,
    hostname_count: 30,
  }),
}))

vi.mock(import('@/lib/api/server/trending-topics'), () => ({
  getTrendingTopics: vi.fn<VitestLooseMock>().mockResolvedValue({
    results: [],
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    topics: {},
    topics_metrics: {},
  }),
}))

vi.mock(import('@/lib/api/server/trending-communities'), () => ({
  getTrendingCommunities: vi.fn<VitestLooseMock>().mockResolvedValue({ results: [] }),
}))

vi.mock(import('@/lib/api/server/trending-referral-programs'), () => ({
  getTrendingReferralPrograms: vi.fn<VitestLooseMock>().mockResolvedValue({ results: [] }),
}))

vi.mock(import('@/components/home/social-mechanics'), () => ({
  SocialMechanics: () => <div data-testid='social-mechanics' />,
}))

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => <script type='application/ld+json' />,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        ...props
      }: {
        children: React.ReactNode
        href: string
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

// Helper to render async Server Components in tests
async function renderHome() {
  const jsx = await Home()
  return render(jsx)
}

describe('Home', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('redirects a signed-in visitor before loading public previews', async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce({
      account_type: null,
      id: 'user-1',
      username: 'user',
      email_address: 'tests+home-8086@voucha.ai',
      roles: ['user'],
    })
    await expect(Home()).rejects.toThrow('redirected')
    expect(redirect).toHaveBeenCalledWith('/feed/news')
    expect(getRssFeeds).not.toHaveBeenCalled()
  })

  it.each([
    getRssFeeds,
    getPlatformStats,
    getTrendingTopics,
    getTrendingCommunities,
    getTrendingReferralPrograms,
  ])('withholds home admission on failed read %#', async read => {
    vi.mocked(read).mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))
    await renderHome()
    expect(screen.getByRole('heading', { level: 1 }).closest('[data-voucha-home]')).toBeNull()
  })

  it('acknowledges healthy previews including empty results', async () => {
    await renderHome()
    expect(screen.getByRole('heading', { level: 1 }).closest('[data-voucha-home]')).toHaveAttribute(
      'data-voucha-home',
      'ready',
    )
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /the social trust network/i,
      }),
    ).toBeInTheDocument()
  })

  it('offers sign-up in the first section and again at the end', async () => {
    await renderHome()
    const heading = screen.getByRole('heading', { level: 1 })
    const [first, last, ...others] = screen.getAllByRole('link', { name: 'Get started for free' })

    expect(others).toHaveLength(0)
    expect(first).toHaveAttribute('href', '/login')
    expect(heading.parentElement).toContainElement(first!)
    expect(heading.parentElement).not.toContainElement(last!)
  })

  it('renders subheading with trust network description', async () => {
    await renderHome()
    expect(
      screen.getByText(
        /News, podcasts, videos, reviews, and referral links from people and sources you trust/i,
      ),
    ).toBeInTheDocument()
  })

  it('requests the five communities in discovery order', async () => {
    await renderHome()
    expect(screen.getByText('Communities to explore on Vouchington')).toBeInTheDocument()
    expect(getTrendingCommunities).toHaveBeenCalledWith({
      searchParams: { limit: 5, sort: 'discovery' },
    })
  })

  it('renders Trending Sources section heading', async () => {
    await renderHome()
    expect(screen.getByRole('heading', { level: 2, name: /trending sources/i })).toBeInTheDocument()
  })

  it('keeps the rest of the page when the trending feeds request fails', async () => {
    vi.mocked(getRssFeeds).mockRejectedValueOnce(new Error('unavailable'))
    await renderHome()
    expect(screen.getByText(/unable to load trending feeds/i)).toBeInTheDocument()
    expect(screen.getByText('467')).toBeInTheDocument()
  })

  it('keeps the feed preview and shows local fallbacks when other homepage reads fail', async () => {
    vi.mocked(getPlatformStats).mockRejectedValueOnce(new Error('unavailable'))
    vi.mocked(getTrendingTopics).mockRejectedValueOnce(new Error('unavailable'))
    vi.mocked(getTrendingCommunities).mockRejectedValueOnce(new Error('unavailable'))
    vi.mocked(getTrendingReferralPrograms).mockRejectedValueOnce(new Error('unavailable'))
    await renderHome()
    expect(screen.queryByText('467')).toBeNull()
    expect(screen.getByText('No trending topics yet.')).toBeInTheDocument()
    expect(screen.getByText('Unable to load communities.')).toBeInTheDocument()
    expect(screen.getByText('Unable to load referral programs.')).toBeInTheDocument()
    expect(screen.getByText('No trending feeds right now.')).toBeInTheDocument()
  })

  it('renders Trending Topics section heading', async () => {
    await renderHome()
    expect(screen.getByRole('heading', { level: 2, name: /trending topics/i })).toBeInTheDocument()
  })

  it('renders pillars section', async () => {
    await renderHome()
    expect(screen.getByRole('heading', { level: 2, name: /the platform/i })).toBeInTheDocument()
  })

  it('renders platform stats bar with mocked data', async () => {
    await renderHome()
    expect(screen.getByText('467')).toBeInTheDocument()
    expect(screen.getByText('Topics')).toBeInTheDocument()
  })

  it('renders CTA for logged-out users', async () => {
    await renderHome()
    expect(screen.getByText('Start your circle of trust.')).toBeInTheDocument()
  })
})
