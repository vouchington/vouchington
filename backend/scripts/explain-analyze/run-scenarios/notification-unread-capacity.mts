import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getUnreadNotificationsSummary } from '@services/notifications/list'
import { getNotificationsWorkLimit } from '@services/notifications/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedNotificationInbox } from '../seed-data/notification-inbox.mts'

const SCENARIO = 'notification-unread-summary-at-cap'
const COUNT_QUERY = 'countUnreadNotifications'
const PAGE_QUERY = 'getUnreadNotificationsSummary'

export async function runNotificationUnreadCapacityScenario(): Promise<void> {
  const limit = 20
  const unreadCount = 2_000
  const cap = getNotificationsWorkLimit('unread_count_cap')
  // The backlog must exceed the cap by far, so a count that still walked every unread row fails
  // the processed-row bound below.
  assert.ok(unreadCount > 10 * (cap + 1))
  registerScenarioContract(SCENARIO, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'notifications', max: cap + 1, captureIndex: 0 },
      { kind: 'maxProcessedRows', relation: 'notifications', max: limit, captureIndex: 1 },
    ],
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
      [COUNT_QUERY, PAGE_QUERY],
      { exactCapturedNames: [COUNT_QUERY, PAGE_QUERY], transaction },
    )
  } finally {
    await write('/* restoreUnreadCapacityStats */ ANALYZE notifications')
  }
}
