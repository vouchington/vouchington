import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/app/mixed-cards.mock-support'
import { listsPage } from '@/test-helpers/app/lists-feed'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface HeaderBag {
  get: (key: string) => string | null
}

const { mockGetList, mockGetListItems, mockGetCurrentUser, mockNotFound, mockHeaders } = vi.hoisted(
  () => ({
    mockGetList: vi.fn<VitestLooseMock>(),
    mockGetListItems: vi.fn<VitestLooseMock>(),
    mockGetCurrentUser: vi.fn<VitestLooseMock>(),
    mockNotFound: vi.fn<() => never>(),
    mockHeaders: vi.fn<() => Promise<HeaderBag>>(),
  }),
)

vi.mock(import('@/lib/api/server/lists'), () => ({
  getList: mockGetList,
  getListItems: mockGetListItems,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(
  import('next/headers'),
  () => ({ headers: mockHeaders }) as unknown as typeof import('next/headers'),
)
vi.mock(
  import('next/navigation'),
  () =>
    ({ ...navMockModule, notFound: mockNotFound }) as unknown as typeof import('next/navigation'),
)
vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        prefetch: _p,
        ...props
      }: {
        children: React.ReactNode
        href: string
        prefetch?: boolean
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
vi.mock(import('./list-page-actions'), () => ({
  ListPageActions: () => <div data-testid='list-page-actions' />,
}))
vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: ({ inactiveLabel }) => <button type='button'>{inactiveLabel}</button>,
}))

import ListPage, { generateMetadata } from './page'

const makeList = (overrides = {}) => ({
  __entity_type: 'list' as const,
  id: 'list-1',
  owner_user_id: 'user-1',
  name: 'My Reading List',
  description: null,
  visibility: 'private' as const,
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
  removed_at: null,
  ...overrides,
})

const emptyItemsResponse = listsPage([])

describe('ListPage', () => {
  beforeEach(() => {
    mockGetList.mockReset()
    mockGetListItems.mockReset()
    mockGetCurrentUser.mockReset()
    mockNotFound.mockReset()
    mockNotFound.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND')
    })
    mockGetCurrentUser.mockResolvedValue(null)
    mockHeaders.mockResolvedValue({ get: () => null })
  })

  it('calls notFound when list does not exist', async () => {
    mockGetList.mockResolvedValue(null)
    await expect(ListPage({ params: Promise.resolve({ id: 'missing' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    )
    expect(mockNotFound).toHaveBeenCalled()
  })

  it('renders the list name', async () => {
    mockGetList.mockResolvedValue({ list: makeList() })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    const heading = document.querySelector('[data-pw="list-name"]')
    expect(heading?.textContent).toContain('My Reading List')
  })

  it('offers follow and RSS to a signed-in visitor to a public list', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'visitor' })
    mockGetList.mockResolvedValue({ list: makeList({ visibility: 'public' }) })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'list-1' }) })
    expect(metadata.alternates?.types?.['application/rss+xml']).toBe('/rss/lists/list-1')
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'RSS feed' })).toHaveAttribute(
      'href',
      '/rss/lists/list-1',
    )
  })

  it('shows empty state when list has no items', async () => {
    mockGetList.mockResolvedValue({ list: makeList() })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    expect(document.querySelector('[data-pw="list-empty"]')).not.toBeNull()
  })

  it('renders articles and posts in list order', async () => {
    mockGetList.mockResolvedValue({ list: makeList() })
    mockGetListItems.mockResolvedValue(listsPage(['article one', 'discussion']))
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    const rows = document.querySelectorAll('[data-pw="list-item"]')
    expect(rows[0]).toHaveTextContent('article one')
    expect(rows[1]).toHaveTextContent('discussion')
  })

  it('keeps hidden articles and posts on the owner’s own list', async () => {
    const list = makeList()
    mockGetCurrentUser.mockResolvedValue({ id: list.owner_user_id })
    mockGetList.mockResolvedValue({ list })
    mockGetListItems.mockResolvedValue({
      ...listsPage(['article one', 'discussion']),
      bookmarks: { 'article one': { hide: true }, discussion: { hide: true } },
    })
    render(await ListPage({ params: Promise.resolve({ id: list.id }) }))
    expect(screen.getByText('article one')).toBeVisible()
    expect(screen.getByText('discussion')).toBeVisible()
  })

  it('renders tabs navigation', async () => {
    mockGetList.mockResolvedValue({ list: makeList() })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    expect(document.querySelector('[data-pw="list-tabs"]')).not.toBeNull()
    expect(document.querySelector('[data-pw="list-tab-all"]')).not.toBeNull()
    expect(document.querySelector('[data-pw="list-tab-reading"]')).not.toBeNull()
    expect(document.querySelector('[data-pw="list-tab-watch"]')).not.toBeNull()
    expect(document.querySelector('[data-pw="list-tab-listen"]')).not.toBeNull()
  })

  it('passes media_type filter for reading tab', async () => {
    mockGetList.mockResolvedValue({ list: makeList() })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    await ListPage({
      params: Promise.resolve({ id: 'list-1' }),
      searchParams: Promise.resolve({ tab: 'reading' }),
    })
    expect(mockGetListItems).toHaveBeenCalledWith(
      'list-1',
      expect.objectContaining({ searchParams: expect.objectContaining({ media_type: 'article' }) }),
    )
  })

  it('shows load-more when has_next_page', async () => {
    mockGetList.mockResolvedValue({ list: makeList() })
    mockGetListItems.mockResolvedValue(listsPage([], 'cursor-123'))
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    expect(screen.getByRole('button', { name: 'Load more' })).toBeVisible()
  })

  it('shows actions for list owner', async () => {
    mockGetList.mockResolvedValue({ list: makeList({ owner_user_id: 'user-1' }) })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1' })
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    expect(screen.getByTestId('list-page-actions')).toBeInTheDocument()
  })

  it('hides actions for non-owner', async () => {
    mockGetList.mockResolvedValue({ list: makeList({ owner_user_id: 'user-1' }) })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    mockGetCurrentUser.mockResolvedValue({ id: 'other-user' })
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    expect(screen.queryByTestId('list-page-actions')).toBeNull()
  })
})

describe('ListPage provenance', () => {
  const staffClient = {
    client_id: 'voucha_fixture_agent',
    client_name: 'Fixture Agent',
    metadata_url: null,
    verified: true,
  }
  const renderList = async (overrides = {}) => {
    mockGetList.mockResolvedValue({ list: makeList(overrides) })
    mockGetListItems.mockResolvedValue(emptyItemsResponse)
    render(await ListPage({ params: Promise.resolve({ id: 'list-1' }) }))
    return document.querySelector('[data-pw="list-header"]')
  }

  beforeEach(() => {
    mockGetList.mockReset()
    mockGetListItems.mockReset()
    mockGetCurrentUser.mockReset()
    mockGetCurrentUser.mockResolvedValue(null)
    mockHeaders.mockResolvedValue({ get: () => null })
  })

  it('shows the public label in the header', async () => {
    const header = await renderList({ provenance: { via: 'api', app: null } })
    expect(header?.querySelector('[data-pw="list-provenance-badge"]')?.textContent).toBe('via API')
  })

  it('shows staff the channel, the raw client and its verification', async () => {
    const header = await renderList({
      provenance: { via: 'mcp', app: null },
      staff_provenance: { created_via: 'mcp', oauth_client: staffClient },
    })
    expect(header?.querySelector('[data-pw="list-provenance-channel"]')?.textContent).toBe(
      'Channel: mcp',
    )
    expect(header?.querySelector('[data-pw="list-provenance-client"]')?.textContent).toContain(
      'Fixture Agent',
    )
    expect(
      header?.querySelector('[data-pw="list-provenance-client-verification"]')?.textContent,
    ).toBe('Verified')
  })

  it('shows nothing for a list created on the web', async () => {
    const header = await renderList()
    expect(header?.querySelector('[data-pw="list-provenance-badge"]')).toBeNull()
    expect(header?.querySelector('[data-pw="list-provenance-channel"]')).toBeNull()
  })
})

describe('generateMetadata', () => {
  it('returns empty object when list not found', async () => {
    mockGetList.mockResolvedValue(null)
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'missing' }) })
    expect(metadata).toEqual({})
  })

  it('returns list name as title with OG metadata', async () => {
    mockGetList.mockResolvedValue({
      list: makeList({ name: 'Test List', description: 'A description' }),
    })
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'list-1' }) })
    expect(metadata.title).toBe('Test List')
    expect(metadata.openGraph).toMatchObject({ title: 'Test List', description: 'A description' })
  })

  it('names itself as the canonical when the list is public', async () => {
    mockGetList.mockResolvedValue({ list: makeList({ visibility: 'public' }) })
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'list-1' }) })
    expect(metadata.robots).toBeUndefined()
    expect(metadata.alternates?.canonical).toBe('/list/list-1')
  })

  it.each(['private', 'unlisted'])('is noindex without a canonical when %s', async visibility => {
    mockGetList.mockResolvedValue({ list: makeList({ visibility }) })
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'list-1' }) })
    expect(metadata.robots).toMatchObject({ index: false })
    expect(metadata.alternates).toEqual({ canonical: null })
  })
})

describe('read ordering', () => {
  it('starts the list read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await renderWhileTranslationsPend(mockGetList, () =>
      ListPage({ params: Promise.resolve({ id: 'list-1' }) }),
    )

    expect(mockGetList).toHaveBeenCalled()
  })
})
