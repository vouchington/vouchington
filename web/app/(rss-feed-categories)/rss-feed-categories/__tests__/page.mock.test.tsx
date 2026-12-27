import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import RssFeedCategoriesPage from '../page'

const mockGetAdminRssFeedCategories = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(import('@/lib/api/server/rss-feed-categories'), () => ({
  getAdminRssFeedCategories: mockGetAdminRssFeedCategories,
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(async () => 'en'),
}))

vi.mock(
  import('../category-row-actions'),
  () => ({ CategoryRowActions: () => null }) as unknown as typeof import('../category-row-actions'),
)
vi.mock(
  import('../status-filter'),
  () =>
    ({ RssFeedCategoryStatusFilter: () => null }) as unknown as typeof import('../status-filter'),
)

describe('RssFeedCategoriesPage', () => {
  it('starts the category read before translations resolve', async () => {
    await renderWhileTranslationsPend(mockGetAdminRssFeedCategories, () =>
      RssFeedCategoriesPage({ searchParams: Promise.resolve({}) }),
    )

    expect(mockGetAdminRssFeedCategories).toHaveBeenCalled()
  })

  it('renders the empty state outside the table scroll region when no categories exist', async () => {
    mockGetAdminRssFeedCategories.mockResolvedValueOnce({
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })

    render(await RssFeedCategoriesPage({ searchParams: Promise.resolve({}) }))

    const region = screen.getByRole('region', { name: 'RSS Feed Categories' })
    const empty = screen.getByText('No categories found')
    expect(empty).toHaveAttribute('data-pw', 'rss-categories-empty')
    expect(region).not.toContainElement(empty)
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('renders the categories table when results exist', async () => {
    mockGetAdminRssFeedCategories.mockResolvedValueOnce({
      results: [{ category_text: 'travel', item_count: 12, rejected: false }],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })

    const { container } = render(await RssFeedCategoriesPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Items' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument()
    expect(container.querySelector('[data-pw="rss-category-row-travel"]')).not.toBeNull()
    expect(screen.getByText('travel')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
  })
})
