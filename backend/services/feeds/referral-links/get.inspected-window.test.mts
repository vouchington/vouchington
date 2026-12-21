import { describe, expect, it } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { paginationConfig } from '@services/pagination'
import { createTestUser } from '@voucha/test-helpers'
import { encodeCursor } from '@modules/pagination'
import { createReferralFeedWindowFixture } from '@voucha/test-helpers/referral-feed-windows'
import { getReferralLinksFeed } from './get.mts'

describe('referral feed pagination', () => {
  it.each(['no follows', 'a follow with no links'])(
    'ends on the first request with %s despite unrelated links',
    async scenario => {
      const fixture = await createReferralFeedWindowFixture(
        Array.from({ length: 11 }, () => 'unfollowed' as const),
      )
      const viewer = scenario === 'no follows' ? await createTestUser() : fixture.viewer
      const page = await getReferralLinksFeed(viewer, 'follow_users', { limit: 1 })
      expect(page.results).toEqual([])
      expect(page.users).toEqual({})
      expect(page.page_info).toEqual({ has_next_page: false, start_cursor: null, end_cursor: null })
    },
  )

  it('does not skip eligible rows buffered beyond the last consumed match', async () => {
    const fixture = await createReferralFeedWindowFixture([
      'visible',
      'unfollowed',
      'visible',
      'visible',
      'visible',
    ])
    const first = await getReferralLinksFeed(fixture.viewer, 'follow_users', {
      limit: 2,
      after: fixture.after,
    })
    expect(first.results.map(row => row.id)).toEqual([fixture.ids[0], fixture.ids[2]])
    expect(first.page_info.end_cursor).toBe(encodeCursor({ id: fixture.ids[2]! }))
    const next = await getReferralLinksFeed(fixture.viewer, 'follow_users', {
      limit: 2,
      after: first.page_info.end_cursor!,
    })
    expect(next.results.map(row => row.id)).toEqual(fixture.ids.slice(3))
    expect(next.page_info.has_next_page).toBe(false)
    expect(next.page_info.end_cursor).toBeNull()
  })

  it('merges eligible links across the scan boundary without skipping the lookahead', async () => {
    overrideDynamicConfigFieldsForTest(paginationConfig, { referral_feed_scan_limit: 2 })
    const fixture = await createReferralFeedWindowFixture([
      'unfollowed',
      'visible',
      'deactivated',
      'deleted',
      'visible',
      'visible',
    ])
    const first = await getReferralLinksFeed(fixture.viewer, 'follow_users', {
      limit: 2,
      after: fixture.after,
    })
    expect(first.results.map(row => row.id)).toEqual([fixture.ids[1], fixture.ids[4]])
    expect(first.page_info.end_cursor).toBe(encodeCursor({ id: fixture.ids[4]! }))
    const last = await getReferralLinksFeed(fixture.viewer, 'follow_users', {
      limit: 2,
      after: first.page_info.end_cursor!,
    })
    expect(last.results.map(row => row.id)).toEqual([fixture.ids[5]])
    expect(last.page_info.has_next_page).toBe(false)
  })

  it('finds older matches behind inactive and unrelated links in one page', async () => {
    const fixture = await createReferralFeedWindowFixture([
      'visible',
      ...Array.from({ length: 12 }, () => ['deleted', 'deactivated', 'unfollowed'] as const).flat(),
      'visible',
    ])
    const page = await getReferralLinksFeed(fixture.viewer, 'follow_users', {
      limit: 2,
      after: fixture.after,
    })
    expect(page.results.map(row => row.id)).toEqual([fixture.ids[0], fixture.ids.at(-1)])
    expect(page.page_info.has_next_page).toBe(false)
    expect(page.page_info.end_cursor).toBeNull()
  })
})
