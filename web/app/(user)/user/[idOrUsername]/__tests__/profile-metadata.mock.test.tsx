import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetResolvedUiLocale, mockGetUserProfile } = vi.hoisted(() => ({
  mockGetResolvedUiLocale: vi.fn<VitestLooseMock>(),
  mockGetUserProfile: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: mockGetResolvedUiLocale,
}))
vi.mock(import('@/lib/api/server'), async importOriginal => {
  const actual = await importOriginal()
  return { ...actual, getUserProfile: mockGetUserProfile }
})

import { generateMetadata } from '../page'

const params = { params: Promise.resolve({ idOrUsername: 'alice' }) }
const user = { id: 'user-alice', username: 'alice', display_account: null }

describe('user profile metadata', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetResolvedUiLocale.mockResolvedValue('en-US')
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
})
