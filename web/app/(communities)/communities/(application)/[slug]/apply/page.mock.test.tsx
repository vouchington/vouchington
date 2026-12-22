import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import CommunityApplyPage, { generateMetadata } from './page'

const { mockGetCommunity, mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetCommunity: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunityDetail: mockGetCommunity,
  getCommunityApplicationQuestions: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

describe('CommunityApplyPage metadata', () => {
  it.each(['private-rewards', 'missing'])(
    'sends signed-out visitors back to %s after login',
    async slug => {
      mockGetCurrentUser.mockResolvedValue(null)
      mockGetCommunity.mockClear()
      const props = { params: Promise.resolve({ slug }) }
      expect(await generateMetadata(props)).toEqual({})
      await expect(CommunityApplyPage(props)).rejects.toMatchObject({
        digest: expect.stringContaining(`/login?next=%2Fcommunities%2F${slug}%2Fapply`),
      })
      expect(mockGetCommunity).not.toHaveBeenCalled()
    },
  )

  it('uses the translated heading for an application preview', async () => {
    mockGetCurrentUser.mockResolvedValue({})
    mockGetCommunity.mockResolvedValue({ application: { name: 'Rewards' } })
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe('Apply to Join Rewards')
  })
})
