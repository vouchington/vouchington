import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render, screen } from '@testing-library/react'
import { createRequire } from 'node:module'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRootMetadata } from '@/lib/seo/metadata'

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

// Next's own resolver imports `server-only`, which throws outside a React Server Components build.
// It loads through Node's `require`, out of `vi.mock`'s reach, so stub it in the require cache.
const nextRequire = createRequire(createRequire(import.meta.url).resolve('next/package.json'))
const serverOnlyPath = nextRequire.resolve('server-only')
nextRequire.cache[serverOnlyPath] = { exports: {}, loaded: true } as NodeJS.Module
const { accumulateMetadata } = nextRequire(
  './dist/lib/metadata/resolve-metadata',
) as typeof import('next/dist/lib/metadata/resolve-metadata')

// What Next.js renders: the root layout's metadata merged with the page's.
async function resolveProfileMetadata() {
  return accumulateMetadata(
    '/user/[idOrUsername]',
    [
      [createRootMetadata(), null],
      [await generateMetadata(params), null],
    ],
    Promise.resolve('/user/alice'),
    { trailingSlash: false, isStaticMetadataRouteFile: false },
  )
}

describe('user profile metadata', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetResolvedUiLocale.mockResolvedValue('en-US')
    mockStructuredDataScript.mockReturnValue(<div data-testid='structured-data' />)
  })

  it('allows indexing and declares a canonical for a search-indexable profile', async () => {
    mockGetUserProfile.mockResolvedValue({ user, is_search_indexable: true })

    const metadata = await resolveProfileMetadata()

    expect(metadata.robots?.basic ?? '').not.toContain('noindex')
    expect(String(metadata.alternates?.canonical?.url)).toContain('/user/alice')
    expect(metadata.alternates?.types?.['application/rss+xml']).toMatchObject([
      { url: expect.stringMatching(/\/rss\/posts\?user=alice$/) },
    ])
  })

  it('returns noindex without a canonical when the profile is not search-indexable', async () => {
    mockGetUserProfile.mockResolvedValue({ user, is_search_indexable: false })

    const metadata = await resolveProfileMetadata()

    expect(metadata.title?.absolute).toContain('alice')
    expect(metadata.robots?.basic).toBe('noindex, nofollow')
    expect(metadata.alternates?.canonical ?? null).toBeNull()
    expect(metadata.alternates?.types ?? null).toBeNull()
    expect(metadata.openGraph?.url ?? null).toBeNull()
    expect(metadata.openGraph?.title?.absolute).toContain('alice')
    expect(metadata.openGraph?.description).toBe('Profile of alice')
    expect(metadata.twitter?.title?.absolute).toContain('alice')
    expect(metadata.twitter?.description).toBe('Profile of alice')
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

describe('read ordering', () => {
  it('starts the profile read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetResolvedUiLocale.mockResolvedValue('en')
    await renderWhileTranslationsPend(mockGetUserProfile, () =>
      UserProfilePage({ params: Promise.resolve({ idOrUsername: 'sam' }) }),
    )

    expect(mockGetUserProfile).toHaveBeenCalled()
  })
})
