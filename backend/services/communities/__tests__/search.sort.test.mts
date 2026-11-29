import { it, expect, beforeAll, describe } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  removeTestCommunityMember,
  insertTestProxyFollowCommunity,
  insertTestProxyMuteCommunity,
  insertTestCommunityListItem,
  insertTestTopic,
  createRandomString,
} from '@voucha/test-helpers'
import { acquirePlatformStatsRefreshReservation } from '@voucha/test-helpers/platform-stats-refresh-reservation'
import { refreshMaterializedViewForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import { searchCommunities } from '../search.mts'
import type { PrivateUser } from '@services/users/types'

describe('search (sort)', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  describe('searchCommunities', () => {
    describe('sort=name (default)', () => {
      it('returns results with page_info', async () => {
        await insertTestCommunity({ createdById: user.id })

        const result = await searchCommunities({ sort: 'name' })
        expect(Array.isArray(result.results)).toBe(true)
        expect(result.page_info).toBeDefined()
        expect(result.community_metrics).toBeDefined()
      })

      it('paginates using name cursor', async () => {
        // Use pure alphanumeric for search to avoid websearch_to_tsquery hyphen issues
        const rand = createRandomString(8)
        const [c1, c2] = await Promise.all([
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} Alpha`,
            slug: `${rand}-alpha`,
          }),
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} Beta`,
            slug: `${rand}-beta`,
          }),
        ])

        const page1 = await searchCommunities({ sort: 'name', limit: 1, search: rand })
        expect(page1.results.length).toBeGreaterThanOrEqual(1)
        expect(page1.page_info.has_next_page).toBe(true)
        // Alpha < Beta alphabetically, so first page should be c1
        expect(page1.results[0]!.id).toBe(c1.id)

        const page2 = await searchCommunities({
          sort: 'name',
          limit: 1,
          after: page1.page_info.end_cursor!,
          search: rand,
        })
        expect(page2.results.length).toBeGreaterThanOrEqual(1)
        expect(page2.results[0]!.id).toBe(c2.id)
      })
    })

    describe('sort=members', () => {
      it('returns community_metrics and orders by member_count desc', async () => {
        const rand = createRandomString(8)
        const [communityFew, communityMany] = await Promise.all([
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} Few`,
            slug: `${rand}-few`,
          }),
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} Many`,
            slug: `${rand}-many`,
          }),
        ])

        // Add several members to communityMany
        const members = await Promise.all(Array.from({ length: 5 }, () => createTestUser()))
        await Promise.all(
          members.map(m =>
            insertTestCommunityMember({ communityId: communityMany.id, userId: m!.id }),
          ),
        )

        await refreshMaterializedViewForTest('mv_community_search_counts')
        const result = await searchCommunities({
          sort: 'members',
          limit: 100,
          search: rand,
        })

        expect(result.community_metrics).toBeDefined()
        const ids = result.results.map(r => r.id)
        expect(ids).toContain(communityMany.id)
        expect(ids).toContain(communityFew.id)
        expect(ids.indexOf(communityMany.id)).toBeLessThan(ids.indexOf(communityFew.id))

        // Verify metrics are present for each result
        for (const community of result.results) {
          expect(result.community_metrics![community.id]).toBeDefined()
        }

        const remainingMember = await createTestUser()
        const reservation = await acquirePlatformStatsRefreshReservation()
        try {
          await insertTestCommunityMember({
            communityId: communityFew.id,
            userId: remainingMember!.id,
          })
          await Promise.all(members.map(m => removeTestCommunityMember(communityMany.id, m!.id)))
          const stalePage = await searchCommunities({ sort: 'members', limit: 100, search: rand })
          expect(stalePage.results.map(row => row.id)).toEqual(ids)
          expect(stalePage.community_metrics[communityMany.id]!.member_count).toBe(members.length)
        } finally {
          await reservation.release()
        }

        await refreshMaterializedViewForTest('mv_community_search_counts')
        const afterRemoval = await searchCommunities({ sort: 'members', limit: 100, search: rand })
        const reorderedIds = afterRemoval.results.map(r => r.id)
        expect(reorderedIds.indexOf(communityFew.id)).toBeLessThan(
          reorderedIds.indexOf(communityMany.id),
        )
        expect(afterRemoval.community_metrics![communityFew.id]!.member_count).toBe(1)
        expect(afterRemoval.community_metrics![communityMany.id]!.member_count).toBe(0)
      })

      it('paginates from a positive snapshot rank to a newly created community', async () => {
        const rand = createRandomString(8)
        const c1 = await insertTestCommunity({
          createdById: user.id,
          name: `${rand} One`,
          slug: `${rand}-one`,
        })

        // Give c1 more members
        const extraMembers = await Promise.all(Array.from({ length: 3 }, () => createTestUser()))
        await Promise.all(
          extraMembers.map(m => insertTestCommunityMember({ communityId: c1.id, userId: m!.id })),
        )

        await refreshMaterializedViewForTest('mv_community_search_counts')
        const reservation = await acquirePlatformStatsRefreshReservation()
        try {
          const c2 = await insertTestCommunity({
            createdById: user.id,
            name: `${rand} Two`,
            slug: `${rand}-two`,
          })
          const page1 = await searchCommunities({ sort: 'members', limit: 1, search: rand })
          expect(page1.results.map(row => row.id)).toEqual([c1.id])
          expect(page1.page_info.has_next_page).toBe(true)

          const page2 = await searchCommunities({
            sort: 'members',
            limit: 1,
            after: page1.page_info.end_cursor!,
            search: rand,
          })
          expect(page2.results.map(row => row.id)).toEqual([c2.id])
          expect(page2.community_metrics[c2.id]!.member_count).toBe(0)
          expect(page2.page_info.has_next_page).toBe(false)
        } finally {
          await reservation.release()
        }
      })
    })

    describe('sort=virtual_subscriptions', () => {
      it('orders by virtual_subscription_count desc and returns metrics', async () => {
        const rand = createRandomString(8)
        const [communityFew, communityMany] = await Promise.all([
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} SubFew`,
            slug: `${rand}-subfew`,
          }),
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} SubMany`,
            slug: `${rand}-submany`,
          }),
        ])

        const subscribers = await Promise.all(Array.from({ length: 4 }, () => createTestUser()))
        await Promise.all([
          insertTestProxyFollowCommunity(subscribers[0]!.id, communityMany.id),
          insertTestProxyFollowCommunity(subscribers[1]!.id, communityMany.id),
          insertTestProxyMuteCommunity(subscribers[2]!.id, communityMany.id),
          insertTestProxyMuteCommunity(subscribers[3]!.id, communityMany.id),
        ])

        await refreshMaterializedViewForTest('mv_community_search_counts')
        const result = await searchCommunities({
          sort: 'virtual_subscriptions',
          limit: 100,
          search: rand,
        })

        expect(result.community_metrics).toBeDefined()
        const ids = result.results.map(r => r.id)
        expect(ids.indexOf(communityMany.id)).toBeLessThan(ids.indexOf(communityFew.id))

        const manyMetrics = result.community_metrics![communityMany.id]!
        expect(manyMetrics.virtual_subscription_count).toBeGreaterThanOrEqual(4)
        expect(manyMetrics.proxy_follow_count).toBeGreaterThanOrEqual(2)
        expect(manyMetrics.proxy_mute_count).toBeGreaterThanOrEqual(2)
      })

      it('keeps list-item communities when there is no text query', async () => {
        const rand = createRandomString(8)
        const member = await createTestUser()
        const [listed, bare] = await Promise.all([
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} Listed`,
            slug: `${rand}-vsub-listed`,
            list_type: 'follow',
          }),
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} Bare`,
            slug: `${rand}-vsub-bare`,
            list_type: 'mute',
          }),
        ])
        const topicId = await insertTestTopic({
          name: `Search Topic ${rand}`,
          slug: `search-topic-${rand}`,
          createdById: user.id,
        })
        await insertTestCommunityListItem({
          communityId: listed.id,
          itemType: 'topic',
          entityId: topicId,
        })
        await Promise.all([
          insertTestCommunityMember({ communityId: listed.id, userId: member.id }),
          insertTestCommunityMember({ communityId: bare.id, userId: member.id }),
        ])

        await refreshMaterializedViewForTest('mv_community_search_counts')
        const ids = (
          await searchCommunities({
            currentUser: member,
            memberUserId: member.id,
            hasListItems: true,
            sort: 'virtual_subscriptions',
          })
        ).results.map(community => community.id)

        expect(ids).toContain(listed.id)
        expect(ids).not.toContain(bare.id)
      })
    })
  })
})
