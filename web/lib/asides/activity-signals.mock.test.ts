import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock(import('@/lib/api/server'), () => ({
  getMyNudgeSignals: vi.fn<VitestLooseMock>(),
  getMyLandingPages: vi.fn<VitestLooseMock>(),
  getMyCommunities: vi.fn<VitestLooseMock>(),
}))

import { getMyNudgeSignals, getMyLandingPages, getMyCommunities } from '@/lib/api/server'
import {
  hasCreatedPost,
  followsAnyTopic,
  followsAnyUser,
  hasLandingPage,
  hasJoinedCommunity,
} from './activity-signals'

const mockGetMyNudgeSignals = vi.mocked(getMyNudgeSignals)
const mockGetMyLandingPages = vi.mocked(getMyLandingPages)
const mockGetMyCommunities = vi.mocked(getMyCommunities)

const noSignals = { has_posted: false, follows_users: false, follows_topics: false }

describe('activity-signals', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe.each([
    { name: 'hasCreatedPost', signal: hasCreatedPost, field: 'has_posted' },
    { name: 'followsAnyUser', signal: followsAnyUser, field: 'follows_users' },
    { name: 'followsAnyTopic', signal: followsAnyTopic, field: 'follows_topics' },
  ] as const)('$name', ({ signal, field }) => {
    it(`returns false when ${field} is false`, async () => {
      mockGetMyNudgeSignals.mockResolvedValue({ ...noSignals })
      expect(await signal()).toBe(false)
    })

    it(`returns true when ${field} is true`, async () => {
      mockGetMyNudgeSignals.mockResolvedValue({ ...noSignals, [field]: true })
      expect(await signal()).toBe(true)
    })

    it('ignores the other signals', async () => {
      mockGetMyNudgeSignals.mockResolvedValue({
        has_posted: true,
        follows_users: true,
        follows_topics: true,
        [field]: false,
      })
      expect(await signal()).toBe(false)
    })

    it('returns true (hides nudge) on API error', async () => {
      mockGetMyNudgeSignals.mockRejectedValue(new Error('api error'))
      expect(await signal()).toBe(true)
    })
  })

  describe('hasLandingPage', () => {
    it('returns false when user has no landing pages', async () => {
      mockGetMyLandingPages.mockResolvedValue({ results: [] } as unknown as Awaited<
        ReturnType<typeof getMyLandingPages>
      >)
      expect(await hasLandingPage()).toBe(false)
    })

    it('returns true when user has at least one landing page', async () => {
      mockGetMyLandingPages.mockResolvedValue({ results: [{ id: 'lp-1' }] } as unknown as Awaited<
        ReturnType<typeof getMyLandingPages>
      >)
      expect(await hasLandingPage()).toBe(true)
    })

    it('returns true (hides nudge) on API error', async () => {
      mockGetMyLandingPages.mockRejectedValue(new Error('api error'))
      expect(await hasLandingPage()).toBe(true)
    })
  })

  describe('hasJoinedCommunity', () => {
    it('returns false when user has no memberships', async () => {
      mockGetMyCommunities.mockResolvedValue({ results: [] } as unknown as Awaited<
        ReturnType<typeof getMyCommunities>
      >)
      expect(await hasJoinedCommunity()).toBe(false)
    })

    it('returns true when user has at least one membership', async () => {
      mockGetMyCommunities.mockResolvedValue({ results: [{ id: 'cm-1' }] } as unknown as Awaited<
        ReturnType<typeof getMyCommunities>
      >)
      expect(await hasJoinedCommunity()).toBe(true)
    })

    it('returns true (hides nudge) on API error', async () => {
      mockGetMyCommunities.mockRejectedValue(new Error('api error'))
      expect(await hasJoinedCommunity()).toBe(true)
    })
  })
})
