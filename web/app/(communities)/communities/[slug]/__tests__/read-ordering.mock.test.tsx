import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { describe, expect, it, vi } from 'vitest'
import CommunityPage from '../page'

const { mockGetCommunity, mockGetCommunityPosts, mockViewer } = vi.hoisted(() => ({
  mockGetCommunity: vi.fn<VitestLooseMock>(),
  mockGetCommunityPosts: vi.fn<VitestLooseMock>(),
  mockViewer: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunityDetail: mockGetCommunity,
  getCommunityPosts: mockGetCommunityPosts,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockViewer }))
vi.mock(import('@/components/communities/community-feed'), () => ({ CommunityFeed: () => <div /> }))
vi.mock(import('@/components/communities/community-contribute-actions'), () => ({
  CommunityContributeActions: () => <div />,
}))
vi.mock(import('@/components/posts/post-filters'), () => ({ PostFilters: () => <div /> }))
vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

const communityData = {
  community: { id: 'community-1', name: 'Rewards', slug: 'rewards', visibility: 'public' },
  membership: null,
}
const params = Promise.resolve({ slug: 'rewards' })

describe('community page read ordering', () => {
  it('starts the posts read before translations resolve', async () => {
    mockViewer.mockResolvedValue(null)
    mockGetCommunity.mockResolvedValue(communityData)
    await renderWhileTranslationsPend(mockGetCommunityPosts, () => CommunityPage({ params }))

    expect(mockGetCommunityPosts).toHaveBeenCalled()
  })

  it('starts the posts read while the viewer is still pending', async () => {
    const viewer = Promise.withResolvers<null>()
    const started = Promise.withResolvers<void>()
    mockViewer.mockReturnValue(viewer.promise)
    mockGetCommunity.mockResolvedValue(communityData)
    mockGetCommunityPosts.mockClear().mockImplementationOnce(() => {
      started.resolve()
      return Promise.resolve(undefined)
    })
    const page = CommunityPage({ params })
    await started.promise
    viewer.resolve(null)
    await page

    expect(mockGetCommunityPosts).toHaveBeenCalledOnce()
  })
})
