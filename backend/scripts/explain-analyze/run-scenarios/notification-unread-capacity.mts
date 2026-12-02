import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getUnreadNotificationsSummary } from '@services/notifications/list'
import { runAndCapture } from '../run-support.mts'
import { seedNotificationInbox } from '../seed-data/notification-inbox.mts'

export async function runNotificationUnreadCapacityScenario(): Promise<void> {
  const limit = 20
  const unreadCount = 2_000
  try {
    await using transaction = await beginTransaction()
    const { recipientId, notifications } = await seedNotificationInbox(transaction, {
      unread: unreadCount,
      backgroundRecipients: 40,
    })
    await transaction('/* analyzeUnreadCapacityFixture */ ANALYZE notifications')
    await runAndCapture(
      'notification-unread-summary-at-cap',
      async () => {
        const summary = await getUnreadNotificationsSummary(recipientId, limit, {
          query: transaction,
        })
        assert.equal(summary.unread_count, unreadCount)
        assert.deepEqual(
          summary.results.map(row => row.id),
          notifications.slice(0, limit).map(row => row.id),
        )
        assert.ok(summary.results.every(row => row.read_at === null))
      },
      undefined,
      'getUnreadNotificationsSummary',
      { transaction },
    )
  } finally {
    await write('/* restoreUnreadCapacityStats */ ANALYZE notifications')
  }
}
