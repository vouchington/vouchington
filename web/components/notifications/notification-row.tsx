'use client'

import { EMPTY_NOTIFICATION_HYDRATION } from './empty-notification-hydration'
import { TimeAgo } from '@/components/shared/time-ago'
import { ReportMenuKebab } from '@/components/shared/report-menu-item'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { NotificationListNotification } from './notification-list-notification'
import { NotificationIcon } from './notification-icon'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { NotificationHydration } from '@/types/api-responses'
import { renderNotificationText } from './notification-text'

interface NotificationRowProps {
  notification: NotificationListNotification
  hydration?: Partial<NotificationHydration>
  onOpen: (notification: NotificationListNotification) => void
  onDelete: (notificationId: string) => void
  deleting?: boolean
  compact?: boolean
}

export function NotificationRow({
  notification,
  hydration = EMPTY_NOTIFICATION_HYDRATION,
  onOpen,
  onDelete,
  deleting,
  compact,
}: NotificationRowProps) {
  const t = useTranslations()
  const { title, body, note } = renderNotificationText({ t, notification, hydration })
  const DismissNotificationIcon = EntityActionIcons.notificationDismiss
  const sendNote = notification.sent_by_id && hydration.public_texts?.[notification.id]
  const report =
    sendNote && notification.sent_by_id ? (
      <ReportMenuKebab
        entityType='user'
        entityId={notification.sent_by_id}
        reportedNote={{ deliveryId: notification.id, text: sendNote }}
        // The delete button beside it is a touchIcon; the same box keeps both on one centre line.
        className='sm:min-h-8 sm:min-w-8'
      />
    ) : null

  if (compact) {
    return (
      <div className='flex items-start gap-2 border-b px-3 py-3 last:border-b-0'>
        <Button
          data-pw='notification-row-open-compact'
          type='button'
          variant='ghost'
          className='h-auto min-w-0 flex-1 flex-col items-start justify-start gap-0 px-0 py-0 text-left hover:bg-transparent'
          onClick={() => onOpen(notification)}
        >
          <span className='flex min-w-0 items-center gap-1.5 self-stretch'>
            <NotificationIcon
              entityType={notification.entity_type}
              size='sm'
            />
            <span className='line-clamp-2 min-w-0 text-sm font-medium whitespace-normal wrap-anywhere'>
              {title}
            </span>
          </span>
          {note ? (
            <span
              className='mt-1 line-clamp-2 self-stretch text-start text-xs whitespace-normal wrap-anywhere text-muted-foreground'
              lang=''
              dir='auto'
              data-pw='notification-row-note'
            >
              {note}
            </span>
          ) : null}
          {body ? (
            <span
              className={cn(
                'line-clamp-2 self-stretch text-xs whitespace-normal wrap-anywhere text-muted-foreground',
                !note && 'mt-1',
              )}
            >
              {body}
            </span>
          ) : null}
        </Button>
        {report}
        <Button
          data-pw='notification-row-delete-compact'
          loading={deleting}
          type='button'
          variant='ghost'
          size='touchIcon'
          className='shrink-0'
          aria-label={t('extracted.notifications.notificationRow.deleteNotification_511c8850')}
          onClick={() => onDelete(notification.id)}
        >
          <DismissNotificationIcon className='h-4 w-4' />
        </Button>
      </div>
    )
  }

  return (
    <div
      className='flex items-start gap-3 border-b p-4 last:border-b-0'
      // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
      data-pw={`notification-item-${notification.entity_type}`}
    >
      <Button
        data-pw='notification-row-open-full'
        type='button'
        variant='ghost'
        className='h-auto min-w-0 flex-1 flex-col items-start justify-start gap-0 px-0 py-0 text-left hover:bg-transparent'
        onClick={() => onOpen(notification)}
      >
        <span className='flex min-w-0 items-center gap-2 self-stretch'>
          <NotificationIcon entityType={notification.entity_type} />
          <span
            className='block min-w-0 text-sm font-medium whitespace-normal wrap-anywhere'
            data-pw='notification-item-title'
          >
            {title}
          </span>
          {!notification.read_at ? (
            <span
              data-pw='notification-unread-indicator'
              className='inline-flex h-2 w-2 rounded-full bg-destructive'
            />
          ) : null}
        </span>
        {note ? (
          <span
            className='mt-1 block self-stretch text-start whitespace-pre-wrap wrap-anywhere text-sm text-muted-foreground'
            lang=''
            dir='auto'
          >
            {note}
          </span>
        ) : null}
        {body ? (
          <span
            className={cn(
              'block whitespace-pre-wrap wrap-anywhere text-sm text-muted-foreground',
              !note && 'mt-1',
            )}
          >
            {body}
          </span>
        ) : null}
        <span className='mt-1 block text-xs text-muted-foreground'>
          <TimeAgo date={notification.created_at} />
        </span>
      </Button>
      {report}
      <Button
        data-pw='notification-row-delete-full'
        loading={deleting}
        type='button'
        variant='ghost'
        size='touchIcon'
        className='shrink-0'
        aria-label={t('extracted.notifications.notificationRow.deleteNotification_511c8850')}
        onClick={() => onDelete(notification.id)}
      >
        {!deleting && <DismissNotificationIcon />}
      </Button>
    </div>
  )
}
