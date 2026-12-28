import { isUnreadCount } from '@/lib/unread-count'
import { reportClientError } from '@/lib/api/client/report-error'
import onError from '@/lib/on-error'
import type { UnreadCount, NotificationsUnreadSummaryResponseBody } from '@/types/api-responses'
import { getMyUnreadNotificationsSummaryClient } from '@/lib/api/client/my'
import { EMPTY_NOTIFICATION_HYDRATION } from './empty-notification-hydration'
import { unreadEventName } from './unread-event'
import { subscribeNotificationChanges } from './notification-changes'
import { startUnreadPoll } from './unread-poll'

const EMPTY_SUMMARY: NotificationsUnreadSummaryResponseBody = {
  poll_interval_seconds: 60,
  unread_count_observed_at_us: 0,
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

export function createInboxStore(userId: string, loadFailureMessage: string) {
  let requestId = 0
  const eventName = unreadEventName(userId)
  let poll: ReturnType<typeof startUnreadPoll> | undefined
  let unsubscribeChanges: (() => void) | undefined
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
        receive: observation => applyCount(observation, false),
      })
      window.addEventListener(eventName, onPageCount)
      unsubscribeChanges = subscribeNotificationChanges(userId, change => {
        if (change.kind === 'deleted' && change.wasUnread) removeDeleted(change.id)
      })
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        window.removeEventListener(eventName, onPageCount)
        unsubscribeChanges?.()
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

  function onPageCount(event: Event) {
    if (event instanceof CustomEvent && isUnreadCount(event.detail)) applyCount(event.detail)
  }

  function applyCount(
    {
      unread_count: count,
      unread_count_capped: capped,
      unread_count_observed_at_us: observedAtUs,
    }: UnreadCount,
    publish = true,
    preview = snapshot.summary,
  ) {
    const current = snapshot.summary
    if (
      !Number.isSafeInteger(observedAtUs) ||
      observedAtUs <= current.unread_count_observed_at_us
    ) {
      if (preview !== current) {
        const { unread_count, unread_count_capped, unread_count_observed_at_us } = current
        setInboxSnapshot({
          summary: { ...preview, unread_count, unread_count_capped, unread_count_observed_at_us },
        })
      }
      return
    }
    setInboxSnapshot({
      summary: {
        ...preview,
        unread_count: count,
        unread_count_capped: capped,
        unread_count_observed_at_us: observedAtUs,
      },
    })
    if (publish) poll?.publish({ count, capped, observedAtUs })
  }

  function removeFromInbox(notificationId: string, receipt: UnreadCount) {
    invalidateInflightRequests()
    applyCount(receipt, true, removeNotification(snapshot.summary, notificationId))
  }

  // Deletes are queued. Keep the estimate local until the next observed count.
  function removeDeleted(notificationId: string) {
    const current = snapshot.summary
    // When the preview holds every unread row, an absent id cannot reduce its count.
    if (
      !current.unread_count_capped &&
      current.results.length === current.unread_count &&
      !current.results.some(row => row.id === notificationId)
    )
      return
    invalidateInflightRequests()
    const summary = removeNotification(snapshot.summary, notificationId)
    setInboxSnapshot({
      summary: {
        ...summary,
        unread_count: Math.max(
          summary.unread_count_capped ? Math.max(1, summary.results.length) : 0,
          summary.unread_count - 1,
        ),
      },
    })
  }

  async function refreshInboxStore(signal?: AbortSignal) {
    const nextRequestId = requestId + 1
    requestId = nextRequestId
    if (!signal) setInboxSnapshot({ loading: true })
    try {
      const summary = await getMyUnreadNotificationsSummaryClient(signal)
      if (nextRequestId !== requestId || signal?.aborted) return
      applyCount(summary, true, summary)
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
      } else if (nextRequestId === requestId) onError(err, { fallback: loadFailureMessage })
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
    applyCount,
  }
}

function removeNotification(
  summary: NotificationsUnreadSummaryResponseBody,
  notificationId: string,
): NotificationsUnreadSummaryResponseBody {
  const results = summary.results.filter(result => result.id !== notificationId)
  return {
    ...summary,
    results,
    notifications: Object.fromEntries(
      Object.entries(summary.notifications).filter(([id]) => id !== notificationId),
    ),
  }
}
