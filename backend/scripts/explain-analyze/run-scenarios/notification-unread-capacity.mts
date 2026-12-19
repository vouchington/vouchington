import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getUnreadNotificationsSummary } from '@services/notifications/list'
import {
  notificationsWorkConfig,
  UNREAD_SUMMARY_MAX_PAGE_SIZE,
} from '@services/notifications/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedNotificationInbox } from '../seed-data/notification-inbox.mts'

const SCENARIO = 'notification-unread-summary-at-cap'
const QUERY = 'getUnreadNotificationsSummary'

export async function runNotificationUnreadCapacityScenario(): Promise<void> {
  const unreadCount = 2_000
  // Pinned, so a configured cap near the backlog size cannot hide a count that walks every unread
  // row: the backlog is 20 times the rows the count may read.
  const cap = 99
  registerScenarioContract(SCENARIO, {
    // The bounded count reads at most cap + 1 unread rows and the page at most one full page.
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'notifications',
        max: cap + 1 + UNREAD_SUMMARY_MAX_PAGE_SIZE,
      },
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
        const summary = await getUnreadNotificationsSummary(
          recipientId,
          UNREAD_SUMMARY_MAX_PAGE_SIZE,
          {
            query: transaction,
          },
        )
        assert.equal(summary.unread_count, cap)
        assert.equal(summary.unread_count_capped, true)
        assert.deepEqual(
          summary.results.map(row => row.id),
          notifications.slice(0, UNREAD_SUMMARY_MAX_PAGE_SIZE).map(row => row.id),
        )
        assert.ok(summary.results.every(row => row.read_at === null))
      },
      undefined,
      QUERY,
      { transaction },
    )
  } finally {
    restoreCap()
    await write('/* restoreUnreadCapacityStats */ ANALYZE notifications')
  }
}
