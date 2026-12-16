import { describe, expect, it } from 'vitest'
import {
  countCapturedQueriesByAnnotation,
  createTestUser,
  enableQueryCapture,
  insertEntityRelation,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  stopTestQueryCapture,
} from '@voucha/test-helpers'
import { getUserCommunitiesCollection } from './profile-collections.mts'
import {
  listUserMemberCommunities,
  countUserMemberCommunities,
} from '@services/communities/members/member-communities'
import { searchCommunities } from '@services/communities/search'
import type { PrivateUser } from '@services/users/types'

describe('community visibility before ban reconciliation', () => {
  it('filters private communities with an active ban in a single batch', async () => {
    const [owner, viewer] = await Promise.all([createTestUser(), createTestUser()])
    const [privateBanned, privateAllowed, publicCommunity] = await Promise.all([
      insertTestCommunity({ createdById: owner.id, visibility: 'private' }),
      insertTestCommunity({ createdById: owner.id, visibility: 'private' }),
      insertTestCommunity({ createdById: owner.id, visibility: 'public' }),
    ])
    for (const community of [privateBanned, privateAllowed, publicCommunity]) {
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner.id,
        role: 'owner',
      })
      await insertTestCommunityMember({ communityId: community.id, userId: viewer.id })
      await insertEntityRelation('relation__user__save__community', viewer.id, community.id)
    }
    await insertTestCommunityBan({
      communityId: privateBanned.id,
      bannedById: owner.id,
      userId: viewer.id,
    })
    await insertTestCommunityBan({
      communityId: privateAllowed.id,
      bannedById: owner.id,
      userId: viewer.id,
      expiresAt: new Date(0),
    })
    await insertTestCommunityBan({
      communityId: publicCommunity.id,
      bannedById: owner.id,
      userId: viewer.id,
    })

    const { result, queries } = await captureQueries(() =>
      getUserCommunitiesCollection(viewer, viewer.id, 'saved'),
    )
    expect(result.results.map(c => c.id).toSorted()).toEqual(
      [privateAllowed.id, publicCommunity.id].toSorted(),
    )
    expect(countCapturedQueriesByAnnotation(queries, 'getCommunityIdsWithActiveBan')).toBe(1)
    const expected = [privateAllowed.id, publicCommunity.id].toSorted()
    for (const user of [viewer, owner]) {
      const memberPage = await listUserMemberCommunities(user.id, viewer)
      expect(memberPage.results.map(member => member.community_id).toSorted()).toEqual(expected)
      expect(await countUserMemberCommunities(user.id, viewer)).toMatchObject({ count: 2 })
    }
    for (const user of [viewer, owner]) {
      const page = await searchCommunities({ currentUser: viewer, memberUserId: user.id })
      expect(page.results.map(community => community.id).toSorted()).toEqual(expected)
    }
    const idOnlyViewer = { id: viewer.id } as PrivateUser
    const idOnlyPage = await listUserMemberCommunities(viewer.id, idOnlyViewer)
    expect(idOnlyPage.results.map(member => member.community_id).toSorted()).toEqual(expected)
  })
})

async function captureQueries<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; queries: ReturnType<typeof stopTestQueryCapture> }> {
  enableQueryCapture()
  try {
    const result = await fn()
    const queries = stopTestQueryCapture()
    return { result, queries }
  } catch (err) {
    stopTestQueryCapture()
    throw err
  }
}
