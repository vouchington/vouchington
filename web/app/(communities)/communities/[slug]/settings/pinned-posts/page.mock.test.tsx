import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeCommunity,
  makeCommunityMember,
  makeCommunityResponse,
} from '@/test-helpers/api-responses/communities'
import Page, { generateMetadata } from './page'

const getCurrentUserMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const getCommunityMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const getCommunityPostsMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const getCommunityPinnedPostsMock = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(
  import('next/headers'),
  () =>
    ({
      headers: async () =>
        new Headers({ 'x-pathname': '/communities/test-community/settings/pinned-posts' }),
    }) as unknown as typeof import('next/headers'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: getCurrentUserMock,
}))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: getCommunityMock,
  getCommunityPosts: getCommunityPostsMock,
  getCommunityPinnedPosts: getCommunityPinnedPostsMock,
}))

vi.mock(import('next/navigation'), () => ({
  notFound: () => {
    throw new Error('not found')
  },
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`)
  },
}))

const community = makeCommunity()
const params = { params: Promise.resolve({ slug: community.slug }) }

describe('CommunityPinnedPostsPage', () => {
  beforeEach(() => {
    getCurrentUserMock.mockReset()
    getCommunityMock.mockReset()
    getCommunityPostsMock.mockReset()
    getCommunityPinnedPostsMock.mockReset()
    getCurrentUserMock.mockResolvedValue({ id: 'user-1' })
    getCommunityMock.mockResolvedValue(
      makeCommunityResponse({ community, membership: makeCommunityMember({ role: 'owner' }) }),
    )
    getCommunityPostsMock.mockResolvedValue({})
    getCommunityPinnedPostsMock.mockResolvedValue({ pinned_posts: [] })
  })

  it('titles the page with a colon, not an em-dash', async () => {
    getCommunityMock.mockResolvedValue({
      community: { name: 'Rewards' },
      membership: { role: 'owner', removed_at: null },
    })
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe('Pinned Posts: Rewards')
  })

  it('loads posts and pinned posts for staff', async () => {
    await Page(params)

    expect(getCommunityPostsMock).toHaveBeenCalledWith(community.slug, {
      searchParams: { time_range: 'all' },
    })
    expect(getCommunityPinnedPostsMock).toHaveBeenCalledWith(community.slug)
  })

  it('redirects a signed-out visitor to login without loading data', async () => {
    getCurrentUserMock.mockResolvedValue(null)

    await expect(Page(params)).rejects.toThrow(
      'redirect:/login?next=%2Fcommunities%2Ftest-community%2Fsettings%2Fpinned-posts',
    )
    expect(getCommunityPostsMock).not.toHaveBeenCalled()
    expect(getCommunityPinnedPostsMock).not.toHaveBeenCalled()
  })
})

describe('read ordering', () => {
  it('starts the staff list read before translations resolve', async () => {
    getCurrentUserMock.mockResolvedValue({ id: 'user-1' })
    getCommunityMock.mockResolvedValue(
      makeCommunityResponse({ community, membership: makeCommunityMember({ role: 'owner' }) }),
    )
    await renderWhileTranslationsPend(getCommunityPinnedPostsMock, () => Page(params))

    expect(getCommunityPinnedPostsMock).toHaveBeenCalled()
  })
})
