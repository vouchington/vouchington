'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import onError from '@/lib/on-error'
import type { Notification } from '@/types/api-responses'
import {
  deleteMyNotification,
  markAllMyNotificationsRead,
  markMyNotificationRead,
} from '@/lib/api/client/my'
import { hasErrorCode } from '@vouchington/api-client'
import { resolveNotificationTarget } from './utils'
import { createInboxStore } from './inbox-store'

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
      const receipt = await markAllMyNotificationsRead()
      store.applyCount(receipt)
      store.invalidateInflightRequests()
      await store.refreshInboxStore()
    } catch (err) {
      onError(err, { fallback: 'Failed to mark notifications as read.' })
    }
  }

  async function handleClickNotification(notification: Notification) {
    try {
      const receipt = await markMyNotificationRead(notification.id)
      store.removeFromInbox(notification.id, receipt)
    } catch (err) {
      // A suspended account can still open the notification. The server refuses the read.
      if (!hasErrorCode(err, 'ACCOUNT_SUSPENDED')) {
        onError(err, { fallback: 'Failed to open notification.' })
        return
      }
    }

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
      store.removeDeleted(notificationId)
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
