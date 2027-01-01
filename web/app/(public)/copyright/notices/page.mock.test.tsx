import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/copyright-notices'), () => ({
  getCopyrightNotices: vi.fn<VitestLooseMock>(),
}))

import { getCopyrightNotices } from '@/lib/api/server/copyright-notices'
import CopyrightNoticesPage, { generateMetadata } from './page'

const searchParams = { searchParams: Promise.resolve({}) }

describe('CopyrightNoticesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('titles the page and keeps it out of search', async () => {
    expect(await generateMetadata()).toMatchObject({
      title: 'Accepted copyright notices',
      robots: { index: false },
    })
  })

  it('shows an empty state when there are no accepted notices', async () => {
    vi.mocked(getCopyrightNotices).mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    render(await CopyrightNoticesPage(searchParams))
    expect(screen.getByText('No accepted copyright notices')).toBeInTheDocument()
  })

  it('keeps load more instead of the empty state when an empty page has a next page', async () => {
    vi.mocked(getCopyrightNotices).mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-1' },
    })
    render(await CopyrightNoticesPage(searchParams))
    expect(screen.queryByText('No accepted copyright notices')).not.toBeInTheDocument()
    expect(screen.getByText('Load more accepted copyright notices')).toBeInTheDocument()
  })
})

describe('read ordering', () => {
  it('starts the notices read before translations resolve', async () => {
    await renderWhileTranslationsPend(vi.mocked(getCopyrightNotices), () =>
      CopyrightNoticesPage(searchParams),
    )

    expect(vi.mocked(getCopyrightNotices)).toHaveBeenCalled()
  })
})
