import { it, expect, describe } from 'vitest'
import { createTestUser, insertTestCommunity, createRandomString } from '@voucha/test-helpers'
import { holdTestCommunitySave } from '@voucha/test-helpers/entities/held-community-save'
import { acquirePlatformStatsRefreshReservation } from '@voucha/test-helpers/platform-stats-refresh-reservation'
import { refreshMaterializedViewForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import { searchCommunities } from '../search.mts'

describe('community search snapshot gap', () => {
  it('returns a community saved after the snapshot took a later id, once across pages', async () => {
    const user = await createTestUser()
    const rand = createRandomString(8)
    const insert = (label: string) => ({
      createdById: user.id,
      name: `${rand} ${label}`,
      slug: `${rand}-${label}`,
    })
    await using slowSave = await holdTestCommunitySave(insert('slow'))
    const slow = slowSave.community
    const later = await insertTestCommunity(insert('later'))
    await refreshMaterializedViewForTest('mv_community_search_counts')
    const reservation = await acquirePlatformStatsRefreshReservation()
    try {
      await slowSave.commit()

      const all = await searchCommunities({ sort: 'members', limit: 10, search: rand })
      expect(all.results.map(row => row.id)).toEqual([later.id, slow.id])

      const page1 = await searchCommunities({ sort: 'members', limit: 1, search: rand })
      expect(page1.results.map(row => row.id)).toEqual([later.id])
      const page2 = await searchCommunities({
        sort: 'members',
        limit: 1,
        after: page1.page_info.end_cursor!,
        search: rand,
      })
      expect(page2.results.map(row => row.id)).toEqual([slow.id])
      expect(page2.page_info.has_next_page).toBe(false)
    } finally {
      await reservation.release()
    }
  })
})
