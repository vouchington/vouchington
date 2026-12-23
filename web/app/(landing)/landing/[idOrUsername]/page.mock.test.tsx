import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicLandingPageView } from '@/components/landing-pages/public-landing-page'
import type { getUserLandingPage } from '@/lib/api/server'
import { publicLandingPage } from '@/storybook/entities/fixtures/landing'
import { generateMetadata as generateNamedMetadata } from './[slug]/page'
import { generateMetadata as generateDefaultMetadata } from './page'

const { mockGetUserLandingPage } = vi.hoisted(() => ({
  mockGetUserLandingPage: vi.fn<typeof getUserLandingPage>(),
}))

vi.mock(import('@/lib/api/server'), async importOriginal => ({
  ...(await importOriginal()),
  getUserLandingPage: mockGetUserLandingPage,
}))

// Metadata does not render the page body, whose Markdown loads the code highlighter.
vi.mock(import('@/components/landing-pages/public-landing-page'), () => ({
  PublicLandingPageView: vi.fn<typeof PublicLandingPageView>(),
}))

const username = publicLandingPage.user.username

const pages = [
  {
    name: 'default',
    load: () => generateDefaultMetadata({ params: Promise.resolve({ idOrUsername: username }) }),
  },
  {
    name: 'named',
    load: () =>
      generateNamedMetadata({ params: Promise.resolve({ idOrUsername: username, slug: 'links' }) }),
  },
]

describe.each(pages)('$name landing page metadata', ({ load }) => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('declares a canonical when the page is search indexable', async () => {
    mockGetUserLandingPage.mockResolvedValue({ ...publicLandingPage, is_search_indexable: true })

    const metadata = await load()

    expect(metadata.robots).toBeUndefined()
    expect(metadata.alternates?.canonical).toContain(`/@${username}`)
  })

  it('is noindex without a canonical, and keeps its share card, when it is not', async () => {
    mockGetUserLandingPage.mockResolvedValue({ ...publicLandingPage, is_search_indexable: false })

    const metadata = await load()

    expect(metadata.robots).toMatchObject({ index: false, follow: false })
    expect(metadata.alternates).toEqual({ canonical: null })
    expect(metadata.openGraph?.url).toBeUndefined()
    expect(metadata.openGraph?.title).toContain(`@${username}`)
  })
})
