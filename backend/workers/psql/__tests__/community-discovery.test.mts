import { describe, expect, it } from 'vitest'
import { COMMUNITY_SEARCH_COUNTS_VIEW, TRENDING_COMMUNITIES_VIEW } from '@queues/psql/config'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { moderatorEvalsConfig } from '@services/classifiers/moderator-evals-config'
import { parseCommunitySearchCursor } from '@services/communities/search/cursor'
import { searchCommunities } from '@services/communities/search'
import {
  createRandomString,
  createTestMembership,
  createTestUser,
  endTestMembershipProjection,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  insertTestCommunityPostReview,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { withMaterializedViewRefreshLockHeldForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import processPsql from '../processors.mts'

async function refresh() {
  await processPsql('refreshMaterializedView', { viewName: COMMUNITY_SEARCH_COUNTS_VIEW })
  await processPsql('refreshMaterializedView', { viewName: TRENDING_COMMUNITIES_VIEW })
}

describe('community discovery refresh', () => {
  it('pages by boosted rank while publishing actual membership and drops the boost on expiry', async ({
    onTestFinished,
  }) => {
    await moderatorEvalsConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, {
        enabled: true,
        discovery_boost: 3,
      }),
    )
    const user = await createTestUser()
    const membership = await createTestMembership({ user_id: user.id })
    const search = createRandomString(12)
    async function community(suffix: string) {
      const row = await insertTestCommunity({
        createdById: user.id,
        name: `${search} ${suffix}`,
        slug: `${search}-${suffix}`,
        visibility: 'public',
      })
      await insertTestCommunityMember({ userId: user.id, communityId: row.id, role: 'owner' })
      const postId = await insertTestPost({
        title: row.name,
        slug: `post-${row.slug}`,
        createdById: user.id,
        communityId: row.id,
        markdown: 'A public post',
        privacy: 'public',
        broadcast: 'everyone',
      })
      await insertTestCommunityPostReview({ communityId: row.id, postId, submittedById: user.id })
      return row.id
    }
    const [older, newer] = [await community('alpha'), await community('beta')].toSorted()
    expect(await claimCommunityClassifierSlot(user.id, older!)).toBe('ok')
    const options = { search, limit: 1 }
    const boosted = ['discovery', 'trending'] as const
    async function expectLeader(id: string) {
      for (const sort of boosted) {
        expect((await searchCommunities({ ...options, sort })).results[0]?.id).toBe(id)
      }
    }
    await withMaterializedViewRefreshLockHeldForTest(async () => {
      for (const fields of [
        { enabled: false, discovery_boost: 3 },
        { enabled: true, discovery_boost: 0 },
      ]) {
        const restore = overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, fields)
        try {
          await refresh()
          await expectLeader(newer!)
        } finally {
          restore()
        }
      }
      await refresh()
      for (const sort of boosted) {
        const first = await searchCommunities({ ...options, sort })
        expect(first.results.map(c => c.id)).toEqual([older])
        expect(first.community_metrics[older!]?.member_count).toBe(1)
        expect(
          parseCommunitySearchCursor(first.page_info.end_cursor ?? undefined, sort).cursorScore,
        ).toBe(sort === 'trending' ? 2 : 1)
        const second = await searchCommunities({
          ...options,
          sort,
          after: first.page_info.end_cursor!,
        })
        expect(second.results.map(c => c.id)).toEqual([newer])
        expect(second.page_info.has_next_page).toBe(false)
      }
      // Two extra members overcome a one-point boost, but not the configured three.
      for (const member of [await createTestUser(), await createTestUser()]) {
        await insertTestCommunityMember({ communityId: newer!, userId: member.id })
      }
      await refresh()
      await expectLeader(older!)
      expect((await searchCommunities({ ...options, sort: 'members' })).results[0]?.id).toBe(newer)
      expect((await searchCommunities({ ...options, sort: 'name' })).results[0]?.name).toBe(
        `${search} alpha`,
      )
      expect(
        (await searchCommunities({ ...options, sort: 'virtual_subscriptions' })).results[0]?.id,
      ).toBe(newer)
      await endTestMembershipProjection(membership.id)
      await refresh()
      await expectLeader(newer!)
    })
  })
})
