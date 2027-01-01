import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WebSearchPage from './page'

vi.mock(
  import('next/navigation'),
  async original =>
    ({
      ...(await original()),
      useRouter: () => ({ push: vi.fn<() => void>() }),
    }) as unknown as typeof import('next/navigation'),
)

const mockGetWebSearch = vi.hoisted(() => vi.fn<VitestLooseMock>())
const mockIsListSearchErrorResult = vi.hoisted(() => vi.fn<VitestLooseMock>())
const mockGetListSearchErrorMessage = vi.hoisted(() => vi.fn<VitestLooseMock>())

const mockGetCurrentUser = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/api/server/web-search'), () => ({
  getWebSearch: mockGetWebSearch,
}))

vi.mock(
  import('@/lib/api/list-search-error'),
  () =>
    ({
      isListSearchErrorResult: mockIsListSearchErrorResult,
      getListSearchErrorMessage: mockGetListSearchErrorMessage,
    }) as unknown as typeof import('@/lib/api/list-search-error'),
)

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}))

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav>breadcrumbs</nav>,
}))

vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <>
      <h1>{title}</h1>
      {actions}
    </>
  ),
}))

vi.mock(import('@/components/shared/client-search-form'), () => ({
  ClientSearchForm: ({ defaultValue }: { defaultValue?: string }) => (
    <input
      aria-label='search'
      defaultValue={defaultValue}
    />
  ),
}))

vi.mock(
  import('@/components/shared/empty-state'),
  () =>
    ({
      EmptyState: ({ title, children }: { title: string; children?: ReactNode }) => (
        <div>
          {title}
          {children}
        </div>
      ),
    }) as unknown as typeof import('@/components/shared/empty-state'),
)

vi.mock(import('@/components/shared/list-search-error'), () => ({
  ListSearchError: ({ message }: { message: string }) => <div>{message}</div>,
}))

vi.mock(import('@/components/web-search/web-search-list-client'), () => ({
  WebSearchListClient: () => <div>web search results</div>,
}))

vi.mock(import('@/components/web-search/vouch-link-button'), () => ({
  VouchLinkButton: ({ loginReturnHref }: { loginReturnHref?: string }) => (
    <div>{loginReturnHref ? 'login to vouch' : 'vouch button'}</div>
  ),
}))

vi.mock(import('@/lib/seo/structured-data'), () => ({
  createCollectionPageSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))
vi.mock(import('@/lib/seo/structured-data-breadcrumbs'), () => ({
  createBreadcrumbSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))

const makePageInfo = () => ({
  has_next_page: false,
  end_cursor: null,
  start_cursor: null,
})

describe('WebSearchPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUser.mockResolvedValue(null)
    mockIsListSearchErrorResult.mockReturnValue(false)
    mockGetListSearchErrorMessage.mockReturnValue(null)
    mockGetWebSearch.mockResolvedValue({ results: [], page_info: makePageInfo() })
  })

  it.each([
    ['community', 'most_vouched', 'Most vouched'],
    ['following', 'recent', 'Recent'],
    ['web', 'trusted', 'Most trusted'],
    ['web', 'relevance', 'Best match'],
  ])('shows %s order %s', async (scope, sort, label) => {
    mockGetCurrentUser.mockResolvedValue({ roles: [] })
    render(await WebSearchPage({ searchParams: Promise.resolve({ scope, query: 'tea', sort }) }))
    expect(screen.getByRole('combobox')).toHaveTextContent(label)
  })
  it('keeps the order between member tabs and drops it on All pages', async () => {
    render(
      await WebSearchPage({
        searchParams: Promise.resolve({ scope: 'community', sort: 'most_vouched', query: 'tea' }),
      }),
    )
    expect(screen.getByText('People I follow').closest('a')).toHaveAttribute(
      'href',
      '/web-search?scope=following&query=tea&sort=most_vouched',
    )
    expect(screen.getByText('All pages').closest('a')).toHaveAttribute(
      'href',
      '/web-search?query=tea',
    )
  })
  it('renders the Web Search heading', async () => {
    const ui = await WebSearchPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.getByRole('heading', { level: 1, name: 'Web Search' })).toBeVisible()
  })

  it.each(['a', 'ab'])('hides sorting when %s is too short to search', async query => {
    render(await WebSearchPage({ searchParams: Promise.resolve({ query }) }))
    expect(mockGetWebSearch).not.toHaveBeenCalled()
    expect(screen.queryByRole('combobox')).toBeNull()
  })
  it('shows empty state when no query is given', async () => {
    const ui = await WebSearchPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.queryByText('Surprise me')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('Search the web')).toBeInTheDocument()
  })

  it('shows results list when a query of 3+ chars is provided', async () => {
    const ui = await WebSearchPage({ searchParams: Promise.resolve({ query: 'example' }) })
    render(ui)
    expect(screen.getByText('web search results')).toBeInTheDocument()
  })

  it('shows error message when search fails with a recognized error', async () => {
    mockGetWebSearch.mockRejectedValue(new Error('search failed'))
    mockGetListSearchErrorMessage.mockReturnValue('Search is temporarily unavailable')
    mockIsListSearchErrorResult.mockReturnValue(true)
    const ui = await WebSearchPage({ searchParams: Promise.resolve({ query: 'example' }) })
    render(ui)
    expect(screen.getByText('Search is temporarily unavailable')).toBeInTheDocument()
  })

  it('lists links the community endorsed without a query', async () => {
    render(await WebSearchPage({ searchParams: Promise.resolve({ scope: 'community' }) }))
    expect(mockGetWebSearch).toHaveBeenCalledWith({ searchParams: { scope: 'community' } })
    expect(screen.getByText('web search results')).toBeInTheDocument()
    expect(screen.getByText('login to vouch')).toBeVisible()
  })

  it('asks a signed-out visitor to sign in for links from people they follow', async () => {
    render(
      await WebSearchPage({ searchParams: Promise.resolve({ scope: 'following', query: 'tea' }) }),
    )
    expect(mockGetWebSearch).not.toHaveBeenCalled()
    const logins = screen
      .getAllByRole('link')
      .map(link => new URL(link.getAttribute('href') ?? '', 'https://voucha.test'))
      .filter(url => url.searchParams.has('next'))
    expect(logins.map(url => url.searchParams.get('next'))).toEqual([
      '/web-search?scope=following&query=tea',
    ])
  })

  it('offers the vouch button and followed links to a signed-in viewer', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'viewer', roles: [] })
    render(await WebSearchPage({ searchParams: Promise.resolve({ scope: 'following' }) }))
    expect(mockGetWebSearch).toHaveBeenCalledWith({ searchParams: { scope: 'following' } })
    expect(screen.getByText('vouch button')).toBeInTheDocument()
  })
})

describe('read ordering', () => {
  beforeEach(() => {
    mockGetCurrentUser.mockResolvedValue(null)
  })

  it('starts the search before translations resolve', async () => {
    await renderWhileTranslationsPend(mockGetWebSearch, () =>
      WebSearchPage({ searchParams: Promise.resolve({ query: 'cards' }) }),
    )

    expect(mockGetWebSearch).toHaveBeenCalled()
  })
})
