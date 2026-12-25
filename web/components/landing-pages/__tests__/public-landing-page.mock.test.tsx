import '@/test-helpers/i18n/mock-json-messages'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { getTranslations } from '@/lib/i18n/get-translations'
import { publicLandingPage } from '@/storybook/entities/fixtures/landing'
import { PublicLandingPageView } from '../public-landing-page'

const { mockStructuredData } = vi.hoisted(() => ({
  mockStructuredData: vi.fn<(props: { data: unknown }) => null>(),
}))

// The real component is async and reads the session and headers, which only a server render has.
vi.mock(import('@/components/seo/anonymous-structured-data-script'), () => ({
  AnonymousStructuredDataScript:
    mockStructuredData as unknown as typeof AnonymousStructuredDataScript,
}))
vi.mock(import('../landing-page-tracker'), () => ({
  LandingPageTracker: ({ children }) => <div>{children}</div>,
}))
vi.mock(import('../public-landing-page-header'), () => ({ PublicLandingPageHeader: () => <div /> }))
vi.mock(import('../public-landing-page-items'), () => ({ PublicLandingPageItems: () => <div /> }))

async function renderPage(isSearchIndexable: boolean) {
  const { container } = render(
    <PublicLandingPageView
      data={{ ...publicLandingPage, is_search_indexable: isSearchIndexable }}
      canonicalPath='/@alex'
      t={await getTranslations()}
    />,
  )
  expect(container.querySelector('[data-pw="landing-page-voucha-cta"]')).not.toBeNull()
}

describe('PublicLandingPageView structured data', () => {
  beforeEach(() => {
    mockStructuredData.mockReset().mockReturnValue(null)
  })

  it('describes the profile when the page is search indexable', async () => {
    await renderPage(true)

    expect(mockStructuredData.mock.calls[0]?.[0].data).toMatchObject({ '@type': 'ProfilePage' })
  })

  it('leaves the profile out when the page is not search indexable', async () => {
    await renderPage(false)

    expect(mockStructuredData).not.toHaveBeenCalled()
  })
})
