import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getUnreadNotificationsSummary } from '@services/notifications/list'
import { notificationsWorkConfig } from '@services/notifications/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedNotificationInbox } from '../seed-data/notification-inbox.mts'

const SCENARIO = 'notification-unread-summary-at-cap'
const COUNT_QUERY = 'countUnreadNotifications'
const PAGE_QUERY = 'getUnreadNotificationsSummary'

export async function runNotificationUnreadCapacityScenario(): Promise<void> {
  const limit = 20
  const unreadCount = 2_000
  // Pinned, so a configured cap near the backlog size cannot hide a count that walks every unread
  // row: the backlog is 20 times the rows the count may read.
  const cap = 99
  registerScenarioContract(SCENARIO, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'notifications', max: cap + 1, captureIndex: 0 },
      { kind: 'maxProcessedRows', relation: 'notifications', max: limit, captureIndex: 1 },
    ],
  })
  await notificationsWorkConfig.waitForInitialization()
  const restoreCap = overrideDynamicConfigFieldsForTest(notificationsWorkConfig, {
    unread_count_cap: cap,
  })
  try {
    await using transaction = await beginTransaction()
    const { recipientId, notifications } = await seedNotificationInbox(transaction, {
      unread: unreadCount,
      backgroundRecipients: 40,
    })
    await transaction('/* analyzeUnreadCapacityFixture */ ANALYZE notifications')
    await runAndCapture(
      SCENARIO,
      async () => {
        const summary = await getUnreadNotificationsSummary(recipientId, limit, {
          query: transaction,
        })
        assert.equal(summary.unread_count, cap)
        assert.equal(summary.unread_count_capped, true)
        assert.deepEqual(
          summary.results.map(row => row.id),
          notifications.slice(0, limit).map(row => row.id),
        )
        assert.ok(summary.results.every(row => row.read_at === null))
      },
      undefined,
      // Hydration reads also run; select the count (capture 0) and the page (capture 1).
      [COUNT_QUERY, PAGE_QUERY],
      { transaction },
    )
  } finally {
    restoreCap()
    await write('/* restoreUnreadCapacityStats */ ANALYZE notifications')
  }
}
