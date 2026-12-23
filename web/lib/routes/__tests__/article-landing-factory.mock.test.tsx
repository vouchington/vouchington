import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { communityCreatorsLanding } from '@ts-shared/route-classification/article-landing-pages/community-creators'
import { whyVouchaLanding } from '@ts-shared/route-classification/article-landing-pages/why-voucha'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { getCurrentUser } from '@/lib/auth/get-current-user'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import { createArticleLandingPage } from '../article-landing-factory'

const { mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<typeof getCurrentUser>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), async importOriginal => ({
  ...(await importOriginal()),
  getCurrentUser: mockGetCurrentUser,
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
  })

  it('publishes its own metadata, sections and related pages', async () => {
    const { generateMetadata, Page } = createArticleLandingPage(whyVouchaLanding)
    const metadata = await generateMetadata()

    expect(metadata.title).toContain('Why Voucha')
    expect(metadata.alternates?.canonical).toBe('/explore/why-voucha')
    render(await Page())
    expect(screen.getByRole('heading', { level: 1, name: 'Why Voucha' })).toBeVisible()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Nobody can buy a ranking' }),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Voucha vs Reddit' })).toHaveAttribute(
      'href',
      '/explore/voucha-vs-reddit',
    )
  })

  it('offers sign-up only to signed-out visitors', async () => {
    const { Page } = createArticleLandingPage(whyVouchaLanding)
    const { unmount } = render(await Page())
    expect(screen.getByRole('link', { name: 'Get started for free' })).toHaveAttribute(
      'href',
      '/login?next=%2F',
    )
    unmount()

    mockGetCurrentUser.mockResolvedValue(member)
    render(await Page())
    expect(screen.queryByRole('link', { name: 'Get started for free' })).toBeNull()
    expect(screen.getByRole('link', { name: 'How Voucha makes money' })).toBeVisible()
  })

  it('sends signed-out visitors through login and members straight to the next step', async () => {
    const { Page } = createArticleLandingPage(communityCreatorsLanding)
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
