import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getTopicsCompare } from '@/lib/api/server/topics-compare'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import { makeMetrics } from '@/test-helpers/components/topics/topic-metrics-fixture'
import CompareSlugPairPage from './page'

vi.mock(import('@/lib/api/server/topics-compare'), () => ({
  getTopicsCompare: vi.fn<typeof getTopicsCompare>(),
}))
vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => createTranslator('en', enMessages),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: async () => null }))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }) => <div>{children}</div>,
}))
vi.mock(import('@/components/seo/anonymous-structured-data-script'), () => ({
  AnonymousStructuredDataScript: vi.fn<() => Promise<null>>(),
}))
vi.mock(import('@/components/ui/breadcrumb'), () => ({ Breadcrumbs: () => null }))

describe('CompareSlugPairPage', () => {
  it.each([
    { minimum: true, expected: '12+' },
    { minimum: false, expected: '12' },
  ])(
    'uses the comparison API minimum marker ($minimum) for both the table and links',
    async ({ minimum, expected }) => {
      vi.mocked(getTopicsCompare).mockResolvedValueOnce({
        counts_are_minimum: minimum,
        topics: {
          a: makeTopic({ id: 'a', name: 'Alpha', slug: 'alpha' }),
          b: makeTopic({ id: 'b', name: 'Beta', slug: 'beta' }),
        },
        topic_metrics: {
          a: makeMetrics({
            id: 'a',
            count: { reviews: 12, discussions: 0, experiences: 0, news: 0, latest: 0 },
          }),
        },
        topic_categories: {},
        topic_elections: {},
        experience_insights: {},
      })
      render(await CompareSlugPairPage({ params: Promise.resolve({ slugPair: 'alpha-vs-beta' }) }))
      expect(screen.getByText(expected)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: `Reviews (${expected})` })).toBeInTheDocument()
      expect(screen.queryByText('0+')).not.toBeInTheDocument()
    },
  )
})
