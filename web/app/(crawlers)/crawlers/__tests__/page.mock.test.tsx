import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCrawlers, mockGetCurrentUser, mockNotFound, mockRequireAdmin } = vi.hoisted(() => ({
  mockGetCrawlers: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
  mockRequireAdmin: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({ getCrawlers: mockGetCrawlers }))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(
  import('next/navigation'),
  () => ({ notFound: mockNotFound }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/auth/require-admin'), () => ({ requireAdmin: mockRequireAdmin }))
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>((title?: string) => ({
    title,
    robots: { index: false },
  })),
}))
vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
      ),
    }) as unknown as typeof import('next/link'),
)

import CrawlersListPage, { generateMetadata } from '../page'

const baseCrawler = {
  id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  hostname_id: 'hid-1',
  hostname: 'crawler.example.com',
  description: 'A test crawler',
  crawler_type: 'fetch',
  priority: 5,
  created_at: '2026-01-01T00:00:00.000Z',
}

describe('CrawlersListPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUser.mockResolvedValue({ id: 'admin', roles: ['administrator'] })
    mockRequireAdmin.mockResolvedValue({ id: 'admin', roles: ['administrator'] })
  })

  it('renders empty state when no crawlers', async () => {
    mockGetCrawlers.mockResolvedValue({ results: [] })
    const { container } = render(await CrawlersListPage())
    expect(screen.getByText('No crawlers configured')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="page-content-wrapper"]')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Crawlers' })).toBeInTheDocument()
  })

  it('renders crawler table when crawlers exist', async () => {
    mockGetCrawlers.mockResolvedValue({ results: [baseCrawler] })
    const { container } = render(await CrawlersListPage())
    expect(screen.getByText('Crawlers')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Hostname' })).toBeInTheDocument()
    expect(screen.getByText('Fetch')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'crawler.example.com' })).toHaveAttribute(
      'href',
      '/crawler/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    )
    expect(screen.queryByText(/aaaaaaaa/)).not.toBeInTheDocument()
    expect(container.querySelector('[data-pw="page-content-wrapper"]')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Crawlers' })).toBeInTheDocument()
  })

  it('propagates error when getCrawlers throws', async () => {
    mockGetCrawlers.mockRejectedValue(new Error('network error'))
    await expect(CrawlersListPage()).rejects.toThrow('network error')
  })

  describe('generateMetadata', () => {
    it('returns empty metadata for non-administrators', async () => {
      mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: [] })
      await expect(generateMetadata()).resolves.toEqual({})
    })

    it('returns titled noindex metadata for administrators', async () => {
      await expect(generateMetadata()).resolves.toEqual({
        title: 'Crawlers',
        robots: { index: false },
      })
    })
  })
})

describe('read ordering', () => {
  it('starts the crawler read before translations resolve', async () => {
    mockRequireAdmin.mockResolvedValue({ id: 'admin', roles: ['administrator'] })
    await renderWhileTranslationsPend(mockGetCrawlers, () => CrawlersListPage())

    expect(mockGetCrawlers).toHaveBeenCalled()
  })
})
