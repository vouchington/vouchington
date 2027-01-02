import { it, expect, describe } from 'vitest'
import { getOwnerProfileMetricsCached } from './metrics-owner-cache.mts'
import { getUserMetricsByAnyCached } from './metrics.mts'
import {
  createTestUser,
  createUserProfileFixture,
  insertEntityRelation,
} from '@voucha/test-helpers'
import { updateUserFields } from '@services/users/update-fields'

function everyList(visible: boolean) {
  return {
    users_following: visible,
    users_followers: visible,
    topics_following: visible,
    rss_feeds_following: visible,
    communities_member: visible,
    shares: visible,
    vouched_links: visible,
  }
}

describe('Profile list audiences', () => {
  it('zeros privacy-restricted collection counts for anonymous and unrelated viewers', async () => {
    const fixture = await createUserProfileFixture({
      suffix: `metrics-restricted-${Date.now()}`,
    })
    const stranger = await createTestUser()
    if (!stranger) throw new Error('Failed to create stranger')
    await insertEntityRelation(
      'relation__user__follow__post',
      fixture.owner.id,
      fixture.discussion.id,
    )
    await updateUserFields(fixture.owner.id, {
      follows_visibility: 'nobody',
      followers_visibility: 'nobody',
      topic_follows_visibility: 'nobody',
      rss_feed_follows_visibility: 'nobody',
      community_memberships_visibility: 'nobody',
      shares_visibility: 'nobody',
      likes_visibility: 'nobody',
    })

    const anonymousMetrics = await getUserMetricsByAnyCached(fixture.owner.id)
    const strangerMetrics = await getUserMetricsByAnyCached(fixture.owner.id, stranger)

    for (const metrics of [anonymousMetrics, strangerMetrics]) {
      expect(metrics?.count).toMatchObject({
        users_following: 0,
        users_followers: 0,
        topics_following: 0,
        rss_feeds_following: 0,
      })
      expect(metrics?.lists_visible).toEqual(everyList(false))
    }
    expect((await getOwnerProfileMetricsCached(fixture.owner))?.lists_visible).toEqual(
      everyList(true),
    )
  })

  it('returns actual collection counts to owners and authorized follower audiences', async () => {
    const fixture = await createUserProfileFixture({
      suffix: `metrics-audiences-${Date.now()}`,
    })
    await insertEntityRelation(
      'relation__user__follow__post',
      fixture.owner.id,
      fixture.discussion.id,
    )
    await updateUserFields(fixture.owner.id, {
      follows_visibility: 'followers',
      followers_visibility: 'followers',
      topic_follows_visibility: 'followers',
      rss_feed_follows_visibility: 'followers',
      community_memberships_visibility: 'followers',
      shares_visibility: 'followers',
      likes_visibility: 'followers',
    })

    const ownerMetrics = await getOwnerProfileMetricsCached(fixture.owner)
    const followerMetrics = await getUserMetricsByAnyCached(fixture.owner.id, fixture.follower)

    expect(ownerMetrics?.count).toMatchObject({
      users_following: 1,
      users_followers: 1,
      topics_following: 1,
      rss_feeds_following: 1,
    })
    expect(followerMetrics?.count).toMatchObject({
      users_following: 1,
      users_followers: 1,
      topics_following: 1,
      rss_feeds_following: 1,
    })
    expect(followerMetrics?.lists_visible).toEqual(everyList(true))
    const anonymousMetrics = await getUserMetricsByAnyCached(fixture.owner.id)
    expect(anonymousMetrics?.lists_visible).toEqual(everyList(false))

    await insertEntityRelation(
      'relation__user__follow__user',
      fixture.owner.id,
      fixture.follower.id,
    )
    await updateUserFields(fixture.owner.id, {
      follows_visibility: 'mutual_followers',
      followers_visibility: 'mutual_followers',
      topic_follows_visibility: 'mutual_followers',
      rss_feed_follows_visibility: 'mutual_followers',
    })

    const mutualFollowerMetrics = await getUserMetricsByAnyCached(
      fixture.owner.id,
      fixture.follower,
    )
    expect(mutualFollowerMetrics?.count).toMatchObject({
      users_following: 2,
      users_followers: 1,
      topics_following: 1,
      rss_feeds_following: 1,
    })
  })

  it('reports each list by its own setting', async () => {
    const owner = await createTestUser()
    await updateUserFields(owner.id, {
      follows_visibility: 'nobody',
      community_memberships_visibility: 'users',
    })

    const anonymousMetrics = await getUserMetricsByAnyCached(owner.id)
    const signedInMetrics = await getUserMetricsByAnyCached(owner.id, await createTestUser())

    expect(anonymousMetrics?.lists_visible).toEqual({
      ...everyList(true),
      users_following: false,
      communities_member: false,
    })
    expect(signedInMetrics?.lists_visible).toEqual({
      ...everyList(true),
      users_following: false,
    })
  })
})
