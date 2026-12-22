import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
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
})
