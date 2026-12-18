import { beforeAll, describe, expect, it } from 'vitest'
import {
  archiveTestCommunity,
  blockUser,
  createTestPost,
  createTestUser,
  followUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import type { PrivateUser, UserMetrics } from '@services/users/types'
import { getUserProfileMetricsByAny } from '../metrics.mts'

// One owner fixture read by every audience. Each count is compared across an anonymous viewer, an
// unrelated signed-in viewer, the owner, an admin, and two related signed-in viewers, so a count
// that differs by audience shows up as a differing value rather than a guess.
describe('profile metrics by viewer audience', () => {
  let owner: PrivateUser
  let admin: PrivateUser
  let unrelated: PrivateUser
  let ownerFollower: PrivateUser
  let rootAuthorFollower: PrivateUser
  let blocked: PrivateUser
  const counts = new Map<string, UserMetrics['count']>()

  beforeAll(async () => {
    const [o, a, u, of, rf, b, rootAuthor] = await Promise.all([
      createTestUser(),
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    owner = o
    admin = a
    unrelated = u
    ownerFollower = of
    rootAuthorFollower = rf
    blocked = b

    await Promise.all([
      followUser(ownerFollower, owner),
      followUser(rootAuthorFollower, rootAuthor),
      blockUser(owner, blocked),
    ])

    // Discussions: one per root audience.
    await Promise.all([
      createTestPost({ user: owner, post_type: 'discussion', broadcast: 'everyone' }),
      createTestPost({ user: owner, post_type: 'discussion', broadcast: 'users' }),
      createTestPost({
        user: owner,
        post_type: 'discussion',
        broadcast: 'followers',
        privacy: 'private',
      }),
      // Reviews: one public, one anonymous.
      createTestPost({ user: owner, post_type: 'review' }),
      createTestPost({ user: owner, post_type: 'review', is_anonymous: true }),
    ])

    // Comments on another author's roots: one public root, one followers-only root.
    const [publicRoot, followersRoot] = await Promise.all([
      createTestPost({ user: rootAuthor, post_type: 'discussion' }),
      createTestPost({
        user: rootAuthor,
        post_type: 'discussion',
        broadcast: 'followers',
        privacy: 'private',
      }),
    ])
    await Promise.all([
      createTestPost({ user: owner, post_type: 'comment', parent_post_id: publicRoot.id }),
      createTestPost({ user: owner, post_type: 'comment', parent_post_id: followersRoot.id }),
    ])

    // Communities: a comment on a community root, a post in an archived community, and
    // memberships with each roster visibility.
    const [publicCommunity, usersRosterCommunity, privateCommunity, archivedCommunity] =
      await Promise.all([
        insertTestCommunity({ createdById: rootAuthor.id }),
        insertTestCommunity({ createdById: rootAuthor.id, member_roster_visibility: 'users' }),
        insertTestCommunity({ createdById: rootAuthor.id, visibility: 'private' }),
        insertTestCommunity({ createdById: rootAuthor.id }),
      ])
    await Promise.all(
      [publicCommunity, usersRosterCommunity, privateCommunity, archivedCommunity].map(c =>
        insertTestCommunityMember({ communityId: c.id, userId: owner.id }),
      ),
    )
    const communityRoot = await createTestPost({
      user: rootAuthor,
      post_type: 'discussion',
      community_id: publicCommunity.id,
    })
    await Promise.all([
      createTestPost({
        user: owner,
        post_type: 'comment',
        parent_post_id: communityRoot.id,
        community_id: publicCommunity.id,
      }),
      createTestPost({
        user: owner,
        post_type: 'discussion',
        community_id: archivedCommunity.id,
      }),
    ])
    await archiveTestCommunity({ communityId: archivedCommunity.id, archivedById: admin.id })

    const viewers: Record<string, PrivateUser | undefined> = {
      anonymous: undefined,
      unrelated,
      blocked,
      ownerFollower,
      rootAuthorFollower,
      owner,
      admin,
    }
    for (const [name, viewer] of Object.entries(viewers)) {
      const metrics = await getUserProfileMetricsByAny(owner.id, { currentUser: viewer })
      if (!metrics) throw new Error(`No metrics for ${name}`)
      counts.set(name, metrics.count)
    }
  })

  const field = (key: keyof UserMetrics['count']) =>
    Object.fromEntries([...counts].map(([name, count]) => [name, count[key]]))

  it('discussions: signed-in viewers see users-broadcast roots, followers see followers roots', () => {
    expect(field('discussions')).toEqual({
      anonymous: 1,
      unrelated: 2,
      blocked: 2,
      ownerFollower: 3,
      rootAuthorFollower: 2,
      owner: 3,
      admin: 3,
    })
  })

  it('reviews: only the owner and admins count anonymous reviews', () => {
    expect(field('reviews')).toEqual({
      anonymous: 1,
      unrelated: 1,
      blocked: 1,
      ownerFollower: 1,
      rootAuthorFollower: 1,
      owner: 2,
      admin: 2,
    })
  })

  it("comments: a followers-only root counts only for followers of that root's author", () => {
    expect(field('comments')).toEqual({
      anonymous: 1,
      unrelated: 1,
      blocked: 1,
      ownerFollower: 1,
      rootAuthorFollower: 2,
      owner: 1,
      admin: 2,
    })
  })

  // An archived community's membership counts for every viewer; the users-roster community
  // counts for signed-in viewers and the private one only for the owner and admins.
  it('communities_member: roster visibility and private communities depend on the viewer', () => {
    expect(field('communities_member')).toEqual({
      anonymous: 2,
      unrelated: 3,
      blocked: 3,
      ownerFollower: 3,
      rootAuthorFollower: 3,
      owner: 4,
      admin: 4,
    })
  })

  it('follow counts are the same for every viewer while collections are visible', () => {
    for (const key of ['users_following', 'users_followers', 'topics_following'] as const) {
      expect({ key, values: [...new Set(Object.values(field(key)))] }).toEqual({
        key,
        values: [key === 'users_followers' ? 1 : 0],
      })
    }
  })
})
