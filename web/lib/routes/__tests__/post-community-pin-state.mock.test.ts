import {
  makeCommunity,
  makeCommunityMember,
  makeCommunityResponse,
} from '@/test-helpers/api-responses'
import { describe, expect, it, vi } from 'vitest'
import { loadPostCommunityPinState } from '../post-community-pin-state'

const { community, pins } = vi.hoisted(() => ({
  community: vi.fn<VitestLooseMock>(),
  pins: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: community,
  getCommunityPinnedPosts: pins,
}))

describe('post community moderation', () => {
  const postCommunity = { slug: 'rewards' }
  const timestamp = '2026-01-01T00:00:00Z'
  it('starts both reads before membership resolves and matches pins by post ID', async () => {
    const membership = Promise.withResolvers<ReturnType<typeof makeCommunityResponse>>()
    community.mockReturnValueOnce(membership.promise)
    pins.mockResolvedValueOnce({ pinned_posts: [{ post_id: 'other' }, { post_id: 'post' }] })
    const result = loadPostCommunityPinState(postCommunity, 'post', false)
    expect(community).toHaveBeenCalledWith('rewards')
    expect(pins).toHaveBeenCalledWith('rewards')
    membership.resolve(
      makeCommunityResponse({ membership: makeCommunityMember({ role: 'moderator' }) }),
    )
    await expect(result).resolves.toEqual({ isCommunityMod: true, isPostPinned: true })
  })

  it.each([
    { role: 'owner', removed: null, archived: null, admin: false, allowed: true },
    { role: 'moderator', removed: timestamp, archived: null, admin: false, allowed: false },
    { role: 'member', removed: null, archived: null, admin: true, allowed: true },
    { role: 'owner', removed: null, archived: timestamp, admin: true, allowed: false },
  ] as const)(
    'checks $role eligibility with removed=$removed archived=$archived admin=$admin',
    async ({ role, removed, archived, admin, allowed }) => {
      community.mockResolvedValueOnce(
        makeCommunityResponse({
          membership: makeCommunityMember({ role, removed_at: removed }),
          community: makeCommunity({ archived_at: archived }),
        }),
      )
      pins.mockResolvedValueOnce({ pinned_posts: [{ post_id: 'other' }] })
      await expect(loadPostCommunityPinState(postCommunity, 'post', admin)).resolves.toEqual({
        isCommunityMod: allowed,
        isPostPinned: false,
      })
    },
  )
})
