import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import {
  createFollowNotification,
  deleteNotification,
  markNotificationRead,
} from '@services/notifications'
import {
  notificationsWorkConfig,
  UNREAD_SUMMARY_MAX_PAGE_SIZE,
} from '@services/notifications/work-limits'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'

// One unread row past the cap's floor, so the lowest allowed cap is exceeded by exactly one row.
const UNREAD = UNREAD_SUMMARY_MAX_PAGE_SIZE + 1
// The route reads the summary with its default page size.
const DEFAULT_PAGE = 10

describe('unread notification count cap — REST and MCP', () => {
  it('keeps the inbox exact when MCP caps a larger backlog', async () => {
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
      [UNREAD, { unread_count: UNREAD, unread_count_capped: false }],
      [
        UNREAD_SUMMARY_MAX_PAGE_SIZE,
        { unread_count: UNREAD_SUMMARY_MAX_PAGE_SIZE, unread_count_capped: true },
      ],
      // A stored cap below the floor reads as the floor.
      [
        UNREAD_SUMMARY_MAX_PAGE_SIZE - 1,
        { unread_count: UNREAD_SUMMARY_MAX_PAGE_SIZE, unread_count_capped: true },
      ],
    ] as const) {
      const restore = overrideDynamicConfigFieldsForTest(notificationsWorkConfig, {
        unread_count_cap: cap,
      })
      try {
        const { rest, mcp } = await read()
        expect(rest).toMatchObject({ unread_count: UNREAD, unread_count_capped: false })
        expect(mcp).toMatchObject(expected)
        // The page lists the newest unread notifications whatever the cap.
        expect(rest.results).toHaveLength(DEFAULT_PAGE)
      } finally {
        restore()
      }
    }
  })
})
