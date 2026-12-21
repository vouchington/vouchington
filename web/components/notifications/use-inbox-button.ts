'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import onError from '@/lib/on-error'
import type { Notification, NotificationsUnreadSummaryResponseBody } from '@/types/api-responses'
import {
  deleteMyNotification,
  getMyUnreadNotificationsSummaryClient,
  markAllMyNotificationsRead,
  markMyNotificationRead,
} from '@/lib/api/client/my'
import { hasErrorCode } from '@vouchington/api-client'
import { resolveNotificationTarget } from './utils'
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

export function useInboxButton(userId: string) {
  const store = useMemo(() => createInboxStore(userId), [userId])
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const { loading, summary } = useSyncExternalStore(
    store.subscribeInboxStore,
    store.getInboxSnapshot,
    store.getInboxSnapshot,
  )

  async function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (nextOpen) await store.refreshInboxStore()
  }

  async function handleMarkAllRead() {
    try {
      await markAllMyNotificationsRead()
      store.invalidateInflightRequests()
      await store.refreshInboxStore()
    } catch (err) {
      onError(err, { fallback: 'Failed to mark notifications as read.' })
    }
  }

  async function handleClickNotification(notification: Notification) {
    let readRecorded = false
    try {
      await markMyNotificationRead(notification.id)
      readRecorded = true
    } catch (err) {
      // A suspended account can still open the notification. The server refuses the read.
      if (!hasErrorCode(err, 'ACCOUNT_SUSPENDED')) {
        onError(err, { fallback: 'Failed to open notification.' })
        return
      }
    }

    if (readRecorded) store.removeFromInbox(notification.id)
    const safeTarget = resolveNotificationTarget(
      notification,
      store.getInboxSnapshot().summary.communities,
    )
    if (!safeTarget) {
      toast.error('Invalid notification target.')
      return
    }
    router.push(safeTarget)
  }

  async function handleDeleteNotification(notificationId: string) {
    try {
      await deleteMyNotification(notificationId)
      store.removeFromInbox(notificationId)
    } catch (err) {
      onError(err, { fallback: 'Failed to delete notification.' })
    }
  }

  return {
    handleClickNotification,
    handleDeleteNotification,
    handleMarkAllRead,
    handleOpenChange,
    loading,
    open,
    setOpen,
    summary,
  }
}

function createInboxStore(userId: string) {
  let requestId = 0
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
        receive(count) {
          invalidateInflightRequests()
          setInboxSnapshot({ summary: { ...snapshot.summary, unread_count: count } })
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
    poll?.publish(snapshot.summary.unread_count)
  }

  async function refreshInboxStore(signal?: AbortSignal) {
    const nextRequestId = requestId + 1
    requestId = nextRequestId
    if (!signal) setInboxSnapshot({ loading: true })
    try {
      const summary = await getMyUnreadNotificationsSummaryClient(signal)
      if (nextRequestId !== requestId || signal?.aborted) return
      setInboxSnapshot({ summary })
      poll?.publish(summary.unread_count)
    } catch (err) {
      if (!signal && nextRequestId === requestId)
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
    unread_count: Math.max(0, summary.unread_count - 1),
    results,
    notifications: Object.fromEntries(
      Object.entries(summary.notifications).filter(([id]) => id !== notificationId),
    ),
  }
}
