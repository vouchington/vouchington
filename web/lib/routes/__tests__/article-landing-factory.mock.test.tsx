import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { communitiesLanding } from '@ts-shared/route-classification/article-landing-pages/communities'
import { creditCardChurningLanding } from '@ts-shared/route-classification/article-landing-pages/credit-card-churning'
import { homeAndFamilyLanding } from '@ts-shared/route-classification/article-landing-pages/home-and-family'
import { vouchingtonLanding } from '@ts-shared/route-classification/article-landing-pages/vouchington'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { getCurrentUser } from '@/lib/auth/get-current-user'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import type { getPosts } from '@/lib/api/server/posts'
import { createArticleLandingPage } from '../article-landing-factory'

const { mockGetCurrentUser, mockGetPosts } = vi.hoisted(() => ({
  mockGetPosts: vi.fn<typeof getPosts>(),
  mockGetCurrentUser: vi.fn<typeof getCurrentUser>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), async importOriginal => ({
  ...(await importOriginal()),
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/api/server/posts'), async importOriginal => ({
  ...(await importOriginal()),
  getPosts: mockGetPosts,
}))

vi.mock(import('@/lib/i18n/use-translations'), async importOriginal => ({
  ...(await importOriginal()),
  useTranslations: () => defaultTranslator,
}))

const member = { id: 'member', roles: [] } as unknown as Awaited<ReturnType<typeof getCurrentUser>>

describe('article landing page', () => {
  beforeEach(() => {
    mockGetCurrentUser.mockReset()
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetPosts.mockReset()
    mockGetPosts.mockResolvedValue({ results: [], posts: {} } as unknown as Awaited<
      ReturnType<typeof getPosts>
    >)
  })

  it('shows matching experiences only on pages that name a template', async () => {
    const { unmount } = render(await createArticleLandingPage(vouchingtonLanding).Page())
    expect(screen.queryByRole('heading', { name: 'Latest experiences' })).toBeNull()
    expect(mockGetPosts).not.toHaveBeenCalled()
    unmount()

    render(await createArticleLandingPage(creditCardChurningLanding).Page())
    expect(screen.getByRole('heading', { level: 2, name: 'Latest experiences' })).toBeVisible()
    expect(mockGetPosts.mock.calls[0]?.[0]?.searchParams).toMatchObject({
      experience_template_key: 'credit_card',
    })
  })

  it('shows cards below the guide, and no empty section', async () => {
    const { Page } = createArticleLandingPage(homeAndFamilyLanding)
    const { container, unmount } = render(await Page())
    expect(screen.getByRole('heading', { level: 1, name: 'Home and family' })).toBeVisible()
    expect(container.querySelector('[data-pw="landing-cards"]')).toBeNull()
    unmount()

    const id = 'moving-day'
    mockGetPosts.mockResolvedValue({
      results: [{ id }],
      posts: { [id]: { id, slug: id, title: 'Moving day', created_at: '2026-12-01T00:00:00Z' } },
    } as unknown as Awaited<ReturnType<typeof getPosts>>)
    render(await Page())
    expect(document.querySelector('[data-pw="landing-cards"]')).toBeVisible()
    expect(screen.getByRole('heading', { level: 2, name: 'Latest experiences' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Moving day' })).toHaveAttribute(
      'href',
      '/experience/moving-day',
    )
    // The section streams in for a member, so nothing may sit below it and move.
    expect(
      screen
        .getByRole('heading', { name: 'Related pages' })
        .compareDocumentPosition(screen.getByRole('link', { name: 'Moving day' })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('gives a member the guide before the cards are read', async () => {
    mockGetCurrentUser.mockResolvedValue(member)
    mockGetPosts.mockReturnValue(new Promise(() => {}))
    const { container } = render(await createArticleLandingPage(homeAndFamilyLanding).Page())

    expect(screen.getByRole('heading', { level: 1, name: 'Home and family' })).toBeVisible()
    expect(container.querySelector('[data-pw="skeleton"]')).toBeVisible()
  })

  it('publishes its own metadata, sections and related pages', async () => {
    const { generateMetadata, Page } = createArticleLandingPage(vouchingtonLanding)
    const metadata = await generateMetadata()

    expect(metadata.title).toContain('Why Vouchington')
    expect(metadata.alternates?.canonical).toBe('/explore/vouchington')
    render(await Page())
    expect(screen.getByRole('heading', { level: 1, name: 'Why Vouchington' })).toBeVisible()
    expect(screen.getByRole('heading', { level: 2, name: 'Rankings and paid plans' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Referral links' })).toHaveAttribute(
      'href',
      '/explore/referral-links',
    )
  })

  it('offers sign-up only to signed-out visitors', async () => {
    const { Page } = createArticleLandingPage(vouchingtonLanding)
    const { unmount } = render(await Page())
    expect(screen.getByRole('link', { name: 'Get started for free' })).toHaveAttribute(
      'href',
      '/login?next=%2F',
    )
    unmount()

    mockGetCurrentUser.mockResolvedValue(member)
    render(await Page())
    expect(screen.queryByRole('link', { name: 'Get started for free' })).toBeNull()
    expect(screen.getByRole('link', { name: 'How Vouchington makes money' })).toBeVisible()
  })

  it('sends signed-out visitors through login and members straight to the next step', async () => {
    const { Page } = createArticleLandingPage(communitiesLanding)
    const { unmount } = render(await Page())
    expect(screen.getByRole('link', { name: 'Create a community' })).toHaveAttribute(
      'href',
      '/login?next=%2Fcommunities%2Fcreate',
    )
    unmount()

    mockGetCurrentUser.mockResolvedValue(member)
    render(await Page())
    expect(screen.getByRole('link', { name: 'Create a community' })).toHaveAttribute(
      'href',
      '/communities/create',
    )
  })
})
