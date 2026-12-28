import { isUnreadCount } from '@/lib/unread-count'
import { reportClientError } from '@/lib/api/client/report-error'
import onError from '@/lib/on-error'
import type { UnreadCount, NotificationsUnreadSummaryResponseBody } from '@/types/api-responses'
import { getMyUnreadNotificationsSummaryClient } from '@/lib/api/client/my'
import { EMPTY_NOTIFICATION_HYDRATION } from './empty-notification-hydration'
import { unreadEventName } from './unread-event'
import { subscribeNotificationChanges } from './notification-changes'
import { removeNotification, previewAfterDeletion } from './inbox-preview'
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
  let previewObservedAtUs = 0
  const deletedIds = new Set<string>()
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

  function removeDeleted(notificationId: string) {
    // Both views can finish a queued delete before the worker removes the row.
    const shown = snapshot.summary.results.some(row => row.id === notificationId)
    if (deletedIds.has(notificationId) && !shown) return
    deletedIds.add(notificationId)
    const summary = previewAfterDeletion(snapshot.summary, notificationId, previewObservedAtUs)
    if (summary === snapshot.summary) return
    invalidateInflightRequests()
    setInboxSnapshot({ summary })
  }

  async function refreshInboxStore(signal?: AbortSignal) {
    const nextRequestId = requestId + 1
    requestId = nextRequestId
    if (!signal) setInboxSnapshot({ loading: true })
    try {
      const summary = await getMyUnreadNotificationsSummaryClient(signal)
      if (nextRequestId !== requestId || signal?.aborted) return
      previewObservedAtUs = summary.unread_count_observed_at_us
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
