'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { requestNavigation } from '@vouchington/react-unsaved-changes'
import { useLoadingIds } from '@/hooks/use-loading-ids'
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
import { reportNotificationChange } from './notification-changes'

export function useInboxButton(userId: string) {
  const t = useTranslations()
  const loadFailureMessage = t('extracted.actions.failedToLoadNotifications_d80ec8ec')
  const store = useMemo(
    () => createInboxStore(userId, loadFailureMessage),
    [userId, loadFailureMessage],
  )
  const { push } = useRouter()
  const { loadingIds, runWithLoadingId } = useLoadingIds()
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
      reportNotificationChange(userId, { kind: 'read-all', hasMore: receipt.has_more })
      await store.refreshInboxStore()
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToMarkNotificationsAsRead_2d1197b3') })
    }
  }

  async function handleClickNotification(notification: Notification) {
    try {
      const receipt = await markMyNotificationRead(notification.id)
      store.removeFromInbox(notification.id, receipt)
    } catch (err) {
      // A suspended account can still open the notification. The server refuses the read.
      if (!hasErrorCode(err, 'ACCOUNT_SUSPENDED')) {
        onError(err, { fallback: t('extracted.actions.failedToOpenNotification_bb5bde06') })
        return
      }
    }

    const safeTarget = resolveNotificationTarget(
      notification,
      store.getInboxSnapshot().summary.communities,
    )
    if (!safeTarget) {
      toast.error(t('extracted.actions.invalidNotificationTarget_b0b45a82'))
      return
    }
    requestNavigation(safeTarget, push)
  }

  async function handleDeleteNotification(notificationId: string) {
    try {
      await deleteMyNotification(notificationId)
      reportNotificationChange(userId, { kind: 'deleted', id: notificationId, wasUnread: true })
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToDeleteNotification_4ce86aef') })
    }
  }

  return {
    handleClickNotification,
    async handleDeleteNotification(id: string) {
      if (!loadingIds.has(id)) await runWithLoadingId(id, () => handleDeleteNotification(id))
    },
    async handleMarkAllRead() {
      if (!loadingIds.has('read-all')) await runWithLoadingId('read-all', handleMarkAllRead)
    },
    handleViewAll() {
      setOpen(false)
      requestNavigation('/my/notifications', push)
    },
    deletingIds: loadingIds,
    markingRead: loadingIds.has('read-all'),
    handleOpenChange,
    loading,
    open,
    setOpen,
    summary,
  }
}
