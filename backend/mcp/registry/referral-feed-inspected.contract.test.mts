import { describe, expect, it } from 'vitest'
import { encodeCursor } from '@modules/pagination'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createReferralFeedWindowFixture } from '@voucha/test-helpers/referral-feed-windows'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

describe('REST and MCP referral feed contract', () => {
  it('skips unrelated links and returns identical matches, cursors and terminal state', async () => {
    const fixture = await createReferralFeedWindowFixture([
      'visible',
      ...Array.from({ length: 20 }, () => 'unfollowed' as const),
      'visible',
    ])
    const request = createRequest()
    await request.authenticateAs(fixture.viewer)
    const caller = { ...fixture.viewer, membership_plan: null }
    let after = fixture.after
    for (const index of [0, 21]) {
      const rest = await request
        .get('/api/v1/feeds/referral_links/follow_users')
        .query({ limit: 1, after })
        .expect(200)
      const mcp = await callStructuredMcpTool(
        caller,
        'read_feed',
        optionArgs('referral_links', {
          feed_type: 'follow_users',
          limit: 1,
          after,
        }),
        ['feeds:read'],
      )
      const id = fixture.ids[index]!
      expect(rest.body.page_info.has_next_page).toBe(index === 0)
      expect(rest.body.page_info.end_cursor).toBe(index === 0 ? encodeCursor({ id }) : null)
      expect(mcp.page_info).toEqual(rest.body.page_info)
      expect(rest.body.results).toMatchObject([{ id }])
      expect(Object.keys(rest.body.users)).toEqual([fixture.author.id])
      expect(mcp.results).toMatchObject([{ id }])
      after = rest.body.page_info.end_cursor
    }
  })
})
