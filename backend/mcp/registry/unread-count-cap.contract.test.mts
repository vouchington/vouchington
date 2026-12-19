import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import {
  createFollowNotification,
  deleteNotification,
  markNotificationRead,
} from '@services/notifications'
import { notificationsWorkConfig } from '@services/notifications/work-limits'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'

const UNREAD = 3

describe('unread notification count cap — REST and MCP', () => {
  it('counts exactly up to the cap and flags a larger backlog the same way on both', async () => {
    const owner = await createTestUser()
    const actors = await Promise.all(Array.from({ length: UNREAD + 2 }, () => createTestUser()))
    const ids: string[] = []
    for (const actor of actors) {
      const [follow] = await createFollowNotification(owner.id, actor.id, actor.username)
      ids.push(follow!.id)
    }
    // A read and a deleted notification never count.
    await markNotificationRead(owner.id, ids[0]!)
    await deleteNotification(owner.id, ids[1]!)

    const request = createRequest()
    await request.authenticateAs(owner)
    const read = async () => ({
      rest: (await request.get('/api/v1/my/notifications/unread').expect(200)).body,
      mcp: await callStructuredMcpTool(
        { ...owner, membership_plan: null },
        'read_my_notifications',
        optionArgs('unread', {}),
        ['notifications:read'],
      ),
    })

    await notificationsWorkConfig.waitForInitialization()
    for (const [cap, expected] of [
      [UNREAD + 1, { unread_count: UNREAD, unread_count_capped: false }],
      [UNREAD, { unread_count: UNREAD, unread_count_capped: false }],
      [UNREAD - 1, { unread_count: UNREAD - 1, unread_count_capped: true }],
    ] as const) {
      const restore = overrideDynamicConfigFieldsForTest(notificationsWorkConfig, {
        unread_count_cap: cap,
      })
      try {
        const { rest, mcp } = await read()
        expect(rest).toMatchObject(expected)
        expect(mcp).toMatchObject(expected)
        // The page still lists every unread notification below the page limit, whatever the cap.
        expect(rest.results).toHaveLength(UNREAD)
      } finally {
        restore()
      }
    }
  })
})
