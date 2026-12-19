import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockGetCurrentUser,
  mockGetResolvedUiLocale,
  mockGetUserProfile,
  mockStructuredDataScript,
  mockUserBioCopy,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockStructuredDataScript: vi.fn<VitestLooseMock>(),
  mockUserBioCopy: vi.fn<VitestLooseMock>(),
  mockGetResolvedUiLocale: vi.fn<VitestLooseMock>(),
  mockGetUserProfile: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: mockGetResolvedUiLocale,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))
vi.mock(import('@/components/users/user-bio-copy'), () => ({
  UserBioCopy: mockUserBioCopy,
}))
vi.mock(import('@/components/seo/anonymous-structured-data-script'), () => ({
  AnonymousStructuredDataScript: mockStructuredDataScript,
}))
vi.mock(import('@/lib/api/server'), async importOriginal => {
  const actual = await importOriginal()
  return { ...actual, getUserProfile: mockGetUserProfile }
})

import UserProfilePage, { generateMetadata } from '../page'

const params = { params: Promise.resolve({ idOrUsername: 'alice' }) }
const user = { id: 'user-alice', username: 'alice', display_account: null }

describe('user profile metadata', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetResolvedUiLocale.mockResolvedValue('en-US')
    mockStructuredDataScript.mockReturnValue(<div data-testid='structured-data' />)
  })

  it('allows indexing and declares a canonical for a search-indexable profile', async () => {
    mockGetUserProfile.mockResolvedValue({ user, is_search_indexable: true })

    const metadata = await generateMetadata(params)

    expect(metadata.robots).not.toMatchObject({ index: false })
    expect(metadata.alternates?.canonical).toContain('/user/alice')
  })

  it('returns noindex without a canonical when the profile is not search-indexable', async () => {
    mockGetUserProfile.mockResolvedValue({ user, is_search_indexable: false })

    const metadata = await generateMetadata(params)

    expect(metadata).toMatchObject({ title: 'alice', robots: { index: false, follow: false } })
    expect(metadata.alternates?.canonical).toBeUndefined()
  })

  it.each([
    { is_search_indexable: true, scripts: 1 },
    { is_search_indexable: false, scripts: 0 },
  ])(
    'emits $scripts structured data scripts when is_search_indexable is $is_search_indexable',
    async ({ is_search_indexable, scripts }) => {
      mockGetUserProfile.mockResolvedValue({ user, is_search_indexable })

      render(await UserProfilePage(params))

      expect(screen.queryAllByTestId('structured-data')).toHaveLength(scripts)
    },
  )
})
