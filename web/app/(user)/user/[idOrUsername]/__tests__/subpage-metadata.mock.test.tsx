import '@/test-helpers/i18n/mock-json-messages'
import type { Metadata } from 'next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCurrentUser, mockGetResolvedUiLocale, mockGetUserProfile } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetResolvedUiLocale: vi.fn<VitestLooseMock>(),
  mockGetUserProfile: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: mockGetResolvedUiLocale,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))
vi.mock(import('@/lib/api/server/users'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    getUserProfile: mockGetUserProfile,
  }
})
vi.mock(import('@/components/users/user-posts-page'), () => ({
  renderUserPostsPage: async () => <div />,
}))
vi.mock(import('@/components/users/paginated-user-referral-link-list'), () => ({
  PaginatedUserReferralLinkList: () => <div />,
}))
vi.mock(import('@/components/users/paginated-user-community-list'), () => ({
  PaginatedUserCommunityList: () => <div />,
}))
vi.mock(import('@/components/users/paginated-user-topic-list'), () => ({
  PaginatedUserTopicList: () => <div />,
}))
vi.mock(import('@/components/users/paginated-user-list'), () => ({
  PaginatedUserList: () => <div />,
}))
vi.mock(import('@/components/users/paginated-user-rss-feed-list'), () => ({
  PaginatedUserRssFeedList: () => <div />,
}))
vi.mock(import('@/components/users/user-relation-route-pages'), () => ({
  UserViewedRssFeedRoute: async () => <div />,
}))

import { generateMetadata as generatePostsMetadata } from '../posts/page'
import { generateMetadata as generateCommentsMetadata } from '../comments/page'
import { generateMetadata as generateDiscussionsMetadata } from '../discussions/page'
import { generateMetadata as generateReviewsMetadata } from '../reviews/page'
import { generateMetadata as generateReferralLinksMetadata } from '../referral-links/page'
import { generateMetadata as generateMemberCommunitiesMetadata } from '../communities/member/page'
import { generateMetadata as generateFollowedTopicsMetadata } from '../topics/following/page'
import { generateMetadata as generateFollowersMetadata } from '../users/followers/page'
import { generateMetadata as generateFollowingUsersMetadata } from '../users/following/page'
import { generateMetadata as generateFollowedSourcesMetadata } from '../rss-feeds/following/page'
import { generateMetadata as generateViewedSourcesMetadata } from '../rss-feeds/viewed/page'

type SubpageMetadataGenerator = (props: {
  params: Promise<{ idOrUsername: string }>
}) => Promise<Metadata>

const PUBLIC_SUBPAGES: ReadonlyArray<{
  route: string
  generateMetadata: SubpageMetadataGenerator
  enTitle: string
  frTitle: string
}> = [
  {
    route: '/user/[idOrUsername]/posts',
    generateMetadata: generatePostsMetadata,
    enTitle: 'Posts: Alice',
    frTitle: 'Publications : Alice',
  },
  {
    route: '/user/[idOrUsername]/comments',
    generateMetadata: generateCommentsMetadata,
    enTitle: 'Comments: Alice',
    frTitle: 'Commentaires : Alice',
  },
  {
    route: '/user/[idOrUsername]/discussions',
    generateMetadata: generateDiscussionsMetadata,
    enTitle: 'Discussions: Alice',
    frTitle: 'Discussions : Alice',
  },
  {
    route: '/user/[idOrUsername]/reviews',
    generateMetadata: generateReviewsMetadata,
    enTitle: 'Reviews: Alice',
    frTitle: 'Avis : Alice',
  },
  {
    route: '/user/[idOrUsername]/referral-links',
    generateMetadata: generateReferralLinksMetadata,
    enTitle: 'Referral links: Alice',
    frTitle: 'Liens de parrainage : Alice',
  },
  {
    route: '/user/[idOrUsername]/communities/member',
    generateMetadata: generateMemberCommunitiesMetadata,
    enTitle: 'Communities: Alice',
    frTitle: 'Communautés : Alice',
  },
  {
    route: '/user/[idOrUsername]/topics/following',
    generateMetadata: generateFollowedTopicsMetadata,
    enTitle: 'Followed topics: Alice',
    frTitle: 'Sujets suivis : Alice',
  },
  {
    route: '/user/[idOrUsername]/users/followers',
    generateMetadata: generateFollowersMetadata,
    enTitle: 'Followers: Alice',
    frTitle: 'Abonnés : Alice',
  },
  {
    route: '/user/[idOrUsername]/users/following',
    generateMetadata: generateFollowingUsersMetadata,
    enTitle: 'Following: Alice',
    frTitle: 'Abonnements : Alice',
  },
  {
    route: '/user/[idOrUsername]/rss-feeds/following',
    generateMetadata: generateFollowedSourcesMetadata,
    enTitle: 'Followed sources: Alice',
    frTitle: 'Sources suivies : Alice',
  },
]

const ALICE_PROFILE = {
  user: {
    id: 'user-alice',
    username: 'alice',
    display_account: { name: 'Alice' },
  },
}

const params = { params: Promise.resolve({ idOrUsername: 'alice' }) }

describe('user profile subpage metadata', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetResolvedUiLocale.mockResolvedValue('en-US')
    mockGetUserProfile.mockResolvedValue(ALICE_PROFILE)
    mockGetCurrentUser.mockResolvedValue(null)
  })

  it.each(PUBLIC_SUBPAGES)(
    'returns a localized noindex title for $route',
    async ({ generateMetadata, enTitle, frTitle }) => {
      const enMetadata = await generateMetadata(params)
      expect(enMetadata).toMatchObject({
        title: enTitle,
        robots: { index: false, follow: false },
      })

      mockGetResolvedUiLocale.mockResolvedValue('fr')
      const frMetadata = await generateMetadata(params)
      expect(frMetadata).toMatchObject({
        title: frTitle,
        robots: { index: false, follow: false },
      })
    },
  )

  it('omits the title when the user profile does not exist', async () => {
    mockGetUserProfile.mockResolvedValue(null)

    const metadata = await generatePostsMetadata(params)
    expect(metadata).toMatchObject({ robots: { index: false, follow: false } })
    expect(metadata.title).toBeUndefined()
  })

  it('falls back to username and then deleted-user copy when display name is absent', async () => {
    mockGetUserProfile.mockResolvedValue({
      user: { id: 'user-tests', username: 'tests', display_account: null },
    })
    expect(
      await generateCommentsMetadata({ params: Promise.resolve({ idOrUsername: 'tests' }) }),
    ).toMatchObject({
      title: 'Comments: tests',
      robots: { index: false, follow: false },
    })

    mockGetUserProfile.mockResolvedValue({
      user: { id: 'user-deleted', username: null, display_account: null },
    })
    expect(
      await generateCommentsMetadata({ params: Promise.resolve({ idOrUsername: 'user-deleted' }) }),
    ).toMatchObject({
      title: 'Comments: Deleted user',
      robots: { index: false, follow: false },
    })
  })

  it('gates the owner-only recently viewed sources title behind owner or admin access', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    const anonMetadata = await generateViewedSourcesMetadata(params)
    expect(anonMetadata).toMatchObject({ robots: { index: false, follow: false } })
    expect(anonMetadata.title).toBeUndefined()

    mockGetCurrentUser.mockResolvedValue({
      id: 'user-bob',
      username: 'bob',
      roles: [],
    })
    const otherUserMetadata = await generateViewedSourcesMetadata(params)
    expect(otherUserMetadata).toMatchObject({ robots: { index: false, follow: false } })
    expect(otherUserMetadata.title).toBeUndefined()

    mockGetCurrentUser.mockResolvedValue({
      id: 'user-alice',
      username: 'alice',
      roles: [],
    })
    expect(await generateViewedSourcesMetadata(params)).toMatchObject({
      title: 'Recently viewed sources: Alice',
      robots: { index: false, follow: false },
    })

    mockGetResolvedUiLocale.mockResolvedValue('fr')
    mockGetCurrentUser.mockResolvedValue({
      id: 'user-admin',
      username: 'admin',
      roles: ['administrator'],
    })
    expect(await generateViewedSourcesMetadata(params)).toMatchObject({
      title: 'Sources consultées récemment : Alice',
      robots: { index: false, follow: false },
    })
  })
})
