'use client'

import { useState, useSyncExternalStore } from 'react'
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

const EMPTY_SUMMARY: NotificationsUnreadSummaryResponseBody = {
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

let requestId = 0
let initialized = false
let snapshot: InboxSnapshot = { loading: false, summary: EMPTY_SUMMARY }
const listeners = new Set<() => void>()

export function useInboxButton() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const { loading, summary } = useSyncExternalStore(
    subscribeInboxStore,
    getInboxSnapshot,
    getInboxSnapshot,
  )

  async function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (nextOpen) await refreshInboxStore()
  }

  async function handleMarkAllRead() {
    try {
      await markAllMyNotificationsRead()
      invalidateInflightRequests()
      await refreshInboxStore()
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

    if (readRecorded) removeFromInbox(notification.id, { refetchCapped: true })
    const safeTarget = resolveNotificationTarget(notification, snapshot.summary.communities)
    if (!safeTarget) {
      toast.error('Invalid notification target.')
      return
    }
    router.push(safeTarget)
  }

  async function handleDeleteNotification(notificationId: string) {
    try {
      await deleteMyNotification(notificationId)
      removeFromInbox(notificationId)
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

function subscribeInboxStore(listener: () => void) {
  listeners.add(listener)
  if (!initialized) {
    initialized = true
    void refreshInboxStore({ showError: false })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) initialized = false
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

function removeFromInbox(notificationId: string, { refetchCapped = false } = {}) {
  invalidateInflightRequests()
  const { unread_count_capped: capped } = snapshot.summary
  setInboxSnapshot({ summary: removeNotification(snapshot.summary, notificationId) })
  // A capped count is a lower bound, so only the server knows the new count. Marking read writes
  // before the request returns; a delete is queued, and refetching could bring the row back.
  if (capped && refetchCapped) void refreshInboxStore({ showError: false })
}

async function refreshInboxStore({ showError = true }: { showError?: boolean } = {}) {
  const nextRequestId = requestId + 1
  requestId = nextRequestId
  setInboxSnapshot({ loading: true })
  try {
    const summary = await getMyUnreadNotificationsSummaryClient()
    if (nextRequestId !== requestId) return false
    setInboxSnapshot({ summary })
    return true
  } catch (err) {
    if (showError && nextRequestId === requestId)
      onError(err, { fallback: 'Failed to load notifications.' })
    return false
  } finally {
    if (nextRequestId === requestId) setInboxSnapshot({ loading: false })
  }
}

function removeNotification(
  summary: NotificationsUnreadSummaryResponseBody,
  notificationId: string,
): NotificationsUnreadSummaryResponseBody {
  const results = summary.results.filter(result => result.id !== notificationId)
  return {
    ...summary,
    ...countAfterRemoval(summary, results.length),
    results,
    notifications: Object.fromEntries(
      Object.entries(summary.notifications).filter(([id]) => id !== notificationId),
    ),
  }
}

/**
 * A capped count of N means more than N unread, so after one removal more than N - 1 remain. That
 * stays a capped count while it covers the listed rows and is above zero; otherwise the listed rows
 * (or the one row known to remain) become an uncapped count, so a capped inbox never shows as empty.
 */
function countAfterRemoval(
  { unread_count: count, unread_count_capped: capped }: NotificationsUnreadSummaryResponseBody,
  listed: number,
): Pick<NotificationsUnreadSummaryResponseBody, 'unread_count' | 'unread_count_capped'> {
  if (!capped) return { unread_count: Math.max(count - 1, 0), unread_count_capped: false }
  const bound = count - 1
  if (bound >= Math.max(listed, 1)) return { unread_count: bound, unread_count_capped: true }
  return { unread_count: Math.max(listed, 1), unread_count_capped: false }
}
