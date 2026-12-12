import { describe, expect, it } from 'vitest'
import { COMMUNITY_SEARCH_COUNTS_VIEW } from '@queues/psql/config'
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
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { withMaterializedViewRefreshLockHeldForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import processPsql from '../processors.mts'

async function refresh() {
  await processPsql('refreshMaterializedView', { viewName: COMMUNITY_SEARCH_COUNTS_VIEW })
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
      return row.id
    }
    const [older, newer] = [await community('alpha'), await community('beta')].toSorted()
    expect(await claimCommunityClassifierSlot(user.id, older!)).toBe('ok')
    const options = { sort: 'members', search, limit: 1 } as const
    await withMaterializedViewRefreshLockHeldForTest(async client => {
      for (const fields of [
        { enabled: false, discovery_boost: 3 },
        { enabled: true, discovery_boost: 0 },
      ]) {
        const restore = overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, fields)
        try {
          await refresh()
          expect((await searchCommunities(options)).results[0]?.id).toBe(newer)
        } finally {
          restore()
        }
      }
      await refresh()
      const rank = await client.query(
        '/* communityDiscoveryTest */ SELECT discovery_score FROM mv_community_search_counts WHERE community_id = $1',
        [older],
      )
      expect(rank.rows).toEqual([{ discovery_score: 4 }])
      const first = await searchCommunities(options)
      expect(first.results.map(c => c.id)).toEqual([older])
      expect(first.community_metrics[older!]?.member_count).toBe(1)
      expect(
        parseCommunitySearchCursor(first.page_info.end_cursor ?? undefined, 'members').cursorScore,
      ).toBe(1)
      const second = await searchCommunities({ ...options, after: first.page_info.end_cursor! })
      expect(second.results.map(c => c.id)).toEqual([newer])
      expect(second.page_info.has_next_page).toBe(false)
      await endTestMembershipProjection(membership.id)
      await refresh()
      expect((await searchCommunities(options)).results[0]?.id).toBe(newer)
    })
  })
})
