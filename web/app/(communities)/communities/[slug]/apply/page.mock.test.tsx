import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { generateMetadata } from './page'

const { mockGetCommunity } = vi.hoisted(() => ({ mockGetCommunity: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: mockGetCommunity,
  getCommunityApplicationQuestions: vi.fn<VitestLooseMock>(),
}))

describe('CommunityApplyPage metadata', () => {
  it('titles the page with a colon, not an em-dash', async () => {
    mockGetCommunity.mockResolvedValue({ community: { name: 'Rewards' } })
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe('Apply: Rewards')
  })
})
