import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { generateMetadata } from './page'

const { mockGetCommunity } = vi.hoisted(() => ({ mockGetCommunity: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunityDetail: mockGetCommunity,
  getCommunityApplicationQuestions: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue({}),
}))

describe('CommunityApplyPage metadata', () => {
  it('uses the translated heading for an application preview', async () => {
    mockGetCommunity.mockResolvedValue({ application: { name: 'Rewards' } })
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe('Apply to Join Rewards')
  })
})
