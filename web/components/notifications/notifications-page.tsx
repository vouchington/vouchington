'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import type {
  NotificationsResponseBody,
  WebPushSubscriptionsResponseBody,
} from '@/types/api-responses'
import {
  deleteMyNotification,
  markAllMyNotificationsRead,
  markMyNotificationReadKeepalive,
} from '@/lib/api/client/my'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { navigateToTarget, resolveNotificationTarget } from './utils'
import type { NotificationListNotification } from './notification-list-notification'
import onError from '@/lib/on-error'
import { PushNotificationsPanel } from './push-notifications-panel'
import { mergeNotificationPages } from './merged-notifications'
import { NotificationsHeader } from './notifications-header'
import { NotificationsListPanel } from './notifications-list-panel'
import { useNotificationPushActions } from './use-notification-push-actions'
import { reportUnreadCount } from './unread-event'
import { reportNotificationChange, subscribeNotificationChanges } from './notification-changes'
import { useMarkAllReadProgress } from './use-mark-all-read-progress'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'

import type { NotificationPushSubscription } from './notification-push-subscription'
export type { NotificationPushSubscription } from './notification-push-subscription'

export function NotificationsPage({
  userId,
  initialNotifications,
  initialSubscriptions,
}: {
  userId: string
  initialNotifications: NotificationsResponseBody
  initialSubscriptions: WebPushSubscriptionsResponseBody | NotificationPushSubscription[]
}) {
  const {
    pages,
    hasNextPage,
    endCursor,
    loadMore,
    loadingMore,
    fetchError,
    clearError,
    resetKey,
    resetToFirstPage,
  } = usePaginatedList(initialNotifications, '/api/v1/my/notifications', {})
  const t = useTranslations()
  const pushActions = useNotificationPushActions(initialSubscriptions)
  const handleLoadMorePushSubscriptions = pushActions.pagination.loadMore
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set())
  const [readAtById, setReadAtById] = useState<Record<string, string>>({})
  const { readAllPending, refreshingReadState, refreshReadState, setReadAllPending } =
    useMarkAllReadProgress(userId, resetToFirstPage)

  const notifications = mergeNotificationPages(pages, deletedIds, readAtById)

  function markLoadedRowsRead() {
    setReadAllPending(false)
    setReadAtById(() => {
      const now = new Date().toISOString()
      return Object.fromEntries(
        notifications.results.map(notification => [notification.id, notification.read_at ?? now]),
      )
    })
  }

  const onInboxReadAll = useEffectEvent((hasMore: boolean) => {
    if (!hasMore) {
      markLoadedRowsRead()
      return
    }
    setReadAllPending(true)
    refreshReadState().catch(Sentry.captureException)
  })
  useEffect(
    () =>
      subscribeNotificationChanges(userId, change => {
        if (change.kind === 'deleted') setDeletedIds(prev => new Set([...prev, change.id]))
        else onInboxReadAll(change.hasMore)
      }),
    [userId],
  )

  // Zero-arg `new Date()` stays inside the state updaters. Render reads `read_at`, so a clock
  // read in the handler body is an impure render.
  function handleMarkRead(notification: NotificationListNotification) {
    const readAt = readAtById[notification.id] ?? notification.read_at
    setReadAtById(prev => ({
      ...prev,
      [notification.id]: readAt ?? new Date().toISOString(),
    }))
    markMyNotificationReadKeepalive(notification.id)
      .then(count => reportUnreadCount(userId, count))
      .catch(Sentry.captureException)
    const target = resolveNotificationTarget(notification, notifications.communities)
    if (target) navigateToTarget(target)
  }

  async function handleDelete(notificationId: string) {
    try {
      await deleteMyNotification(notificationId)
      reportNotificationChange(userId, {
        kind: 'deleted',
        id: notificationId,
        wasUnread: notifications.notifications[notificationId]?.read_at === null,
      })
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToDeleteNotification_4ce86aef') })
    }
  }

  async function handleMarkAllRead() {
    try {
      const result = await markAllMyNotificationsRead()
      reportUnreadCount(userId, result)
      if (result.has_more) {
        setReadAllPending(true)
        await refreshReadState()
        return
      }
      markLoadedRowsRead()
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToMarkNotificationsAsRead_2d1197b3') })
    }
  }

  return (
    <div className='space-y-4'>
      <NotificationsHeader
        canMarkAllRead={!notifications.results.every(result => result.read_at)}
        markingRead={loadingIds.has('read-all') || refreshingReadState}
        onMarkAllRead={() => runWithLoadingId('read-all', handleMarkAllRead)}
      />
      {readAllPending && (
        <div className='flex items-center justify-between gap-3 text-sm text-muted-foreground'>
          <output>{t('extracted.notifications.notificationsPage.markAllPending_3955')}</output>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={refreshingReadState}
            onClick={() => refreshReadState().catch(Sentry.captureException)}
          >
            {t('extracted.notifications.notificationsPage.refreshReadState_3955')}
          </Button>
        </div>
      )}

      <InfiniteScroll
        itemCount={pushActions.subscriptionCount}
        hasNextPage={pushActions.pagination.hasNextPage}
        endCursor={pushActions.pagination.endCursor}
        onLoadMore={handleLoadMorePushSubscriptions}
        loadingMore={pushActions.pagination.loadingMore}
        fetchError={pushActions.pagination.fetchError}
        clearError={pushActions.pagination.clearError}
        resetKey={pushActions.pagination.resetKey}
      >
        <PushNotificationsPanel
          currentSubscriptionId={pushActions.currentSubscriptionId}
          pushEnabled={pushActions.pushEnabled}
          pushStatus={pushActions.pushStatus}
          onDisablePush={pushActions.handleDisablePush}
          onEnablePush={pushActions.handleEnablePush}
        />
      </InfiniteScroll>

      <NotificationsListPanel
        endCursor={endCursor}
        fetchError={fetchError}
        hasNextPage={hasNextPage}
        notifications={notifications}
        loadingMore={loadingMore}
        clearError={clearError}
        resetKey={resetKey}
        loadMore={loadMore}
        deletingIds={loadingIds}
        onDelete={id => runWithLoadingId(id, () => handleDelete(id))}
        onOpen={handleMarkRead}
      />
    </div>
  )
}
