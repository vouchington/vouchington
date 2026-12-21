import { reportClientError } from '@/lib/api/client/report-error'
import onError from '@/lib/on-error'
import type { NotificationsUnreadSummaryResponseBody } from '@/types/api-responses'
import { getMyUnreadNotificationsSummaryClient } from '@/lib/api/client/my'
import { EMPTY_NOTIFICATION_HYDRATION } from './empty-notification-hydration'
import { startUnreadPoll } from './unread-poll'

const EMPTY_SUMMARY: NotificationsUnreadSummaryResponseBody = {
  poll_interval_seconds: 60,
  unread_count: 0,
  unread_count_capped: false,
  results: [],
  notifications: {},
  ...EMPTY_NOTIFICATION_HYDRATION,
}

interface InboxSnapshot {
  loading: boolean
  summary: NotificationsUnreadSummaryResponseBody
}

export function createInboxStore(userId: string) {
  let requestId = 0
  let receivedCountSinceRefresh = false
  let poll: ReturnType<typeof startUnreadPoll> | undefined
  let snapshot: InboxSnapshot = { loading: false, summary: EMPTY_SUMMARY }
  const listeners = new Set<() => void>()

  function subscribeInboxStore(listener: () => void) {
    listeners.add(listener)
    if (!poll) {
      poll = startUnreadPoll({
        userId,
        intervalSeconds: () => snapshot.summary.poll_interval_seconds,
        refresh: async signal => {
          if (!snapshot.loading) await refreshInboxStore(signal)
        },
        receive(count, capped) {
          receivedCountSinceRefresh = true
          setInboxSnapshot({
            summary: { ...snapshot.summary, unread_count: count, unread_count_capped: capped },
          })
        },
      })
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        poll?.stop()
        poll = undefined
        invalidateInflightRequests()
      }
    }
  }

  function getInboxSnapshot() {
    return snapshot
  }

  function setInboxSnapshot(next: Partial<InboxSnapshot>) {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }

  function invalidateInflightRequests() {
    requestId += 1
    // The invalidated request skips its own cleanup, so clear its loading state here.
    if (snapshot.loading) setInboxSnapshot({ loading: false })
  }

  // No refetch here: the unread summary reads a replica that may not have the mark-read yet, and a
  // delete is queued, so either could bring the row back. Reopening the inbox refetches the count.
  function removeFromInbox(notificationId: string) {
    invalidateInflightRequests()
    setInboxSnapshot({ summary: removeNotification(snapshot.summary, notificationId) })
    publishCount(snapshot.summary)
  }

  function publishCount(summary: NotificationsUnreadSummaryResponseBody) {
    poll?.publish({ count: summary.unread_count, capped: summary.unread_count_capped })
  }

  async function refreshInboxStore(signal?: AbortSignal) {
    receivedCountSinceRefresh = false
    const nextRequestId = requestId + 1
    requestId = nextRequestId
    if (!signal) setInboxSnapshot({ loading: true })
    try {
      const summary = await getMyUnreadNotificationsSummaryClient(signal)
      if (nextRequestId !== requestId || signal?.aborted) return
      // A newer push or tab message supersedes only the count, never the preview rows.
      if (receivedCountSinceRefresh) {
        const { unread_count, unread_count_capped } = snapshot.summary
        setInboxSnapshot({ summary: { ...summary, unread_count, unread_count_capped } })
        return
      }
      setInboxSnapshot({ summary })
      publishCount(summary)
    } catch (err) {
      if (signal) {
        if (
          signal.aborted ||
          (typeof err === 'object' &&
            err !== null &&
            'name' in err &&
            (err.name === 'AbortError' || err.name === 'TimeoutError'))
        )
          return
        reportClientError(err)
      } else if (nextRequestId === requestId)
        onError(err, { fallback: 'Failed to load notifications.' })
    } finally {
      if (nextRequestId === requestId) setInboxSnapshot({ loading: false })
    }
  }

  return {
    subscribeInboxStore,
    getInboxSnapshot,
    refreshInboxStore,
    invalidateInflightRequests,
    removeFromInbox,
  }
}

function removeNotification(
  summary: NotificationsUnreadSummaryResponseBody,
  notificationId: string,
): NotificationsUnreadSummaryResponseBody {
  const results = summary.results.filter(result => result.id !== notificationId)
  return {
    ...summary,
    // A capped backlog still has unread rows even after removing the entire preview.
    unread_count: Math.max(
      summary.unread_count_capped ? Math.max(1, results.length) : 0,
      summary.unread_count - 1,
    ),
    results,
    notifications: Object.fromEntries(
      Object.entries(summary.notifications).filter(([id]) => id !== notificationId),
    ),
  }
}
