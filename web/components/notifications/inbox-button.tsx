'use client'

import { Bell, CheckCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useId } from 'react'
import { useRouter } from 'next/navigation'
import type { Notification } from '@/types/api-responses'
import type { NotificationListNotification } from './notification-list'
import { NotificationRow } from './notification-row'
import { useInboxButton } from './use-inbox-button'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'

export function InboxButton({ userId }: { userId: string }) {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const { push } = useRouter()
  const titleId = useId()
  const inbox = useInboxButton(userId)
  const { unread_count: count, unread_count_capped: capped } = inbox.summary
  const unreadBadge = count > 0 ? `${count}${capped ? '+' : ''}` : null
  const openInboxLabel =
    unreadBadge === null
      ? t('extracted.notifications.inboxButton.openInbox_0f7bb6eb')
      : capped
        ? t('extracted.notifications.inboxButton.openWithCappedUnreadBadge', {
            badge: String(count),
          })
        : t('extracted.notifications.inboxButton.openWithUnreadBadge', { badge: unreadBadge })

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        {/* Not a menu: a menu cancels Tab, so the buttons in it could not be reached. */}
        <Popover
          modal
          open={inbox.open}
          onOpenChange={inbox.handleOpenChange}
        >
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button
                disabled={!didHydrate}
                variant='ghost'
                size='icon'
                className='relative'
                aria-label={openInboxLabel}
                data-pw='inbox-open-button'
              >
                <Bell className='h-4 w-4' />
                {unreadBadge !== null && (
                  <span className='absolute right-1 top-1 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-xs font-semibold text-destructive-foreground'>
                    {unreadBadge}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <PopoverContent
            aria-labelledby={titleId}
            align='end'
            className='w-[360px] p-0'
          >
            <div className='flex items-center justify-between px-3 py-2'>
              <p
                id={titleId}
                className='text-sm font-semibold'
              >
                {t('extracted.notifications.inboxButton.inbox_94835ea2')}
              </p>
              <Button
                data-pw='inbox-button-mark-all-as-read'
                type='button'
                variant='ghost'
                size='sm'
                className='h-8 px-2 text-xs'
                onClick={inbox.handleMarkAllRead}
                disabled={inbox.summary.unread_count === 0}
              >
                <CheckCheck className='mr-1 h-3 w-3' />
                {t('extracted.notifications.inboxButton.markAllAsRead_d7592650')}
              </Button>
            </div>
            <Separator />
            {/* Radix wraps the rows in a `display: table` box, which grows to fit long text. */}
            <ScrollArea className='max-h-[420px] [&_[data-radix-scroll-area-viewport]>div]:!block'>
              {inbox.loading ? (
                <div className='px-3 py-6 text-sm text-muted-foreground'>
                  {t('extracted.notifications.inboxButton.loadingNotifications_eae12e0d')}
                </div>
              ) : inbox.summary.results.length === 0 ? (
                <div className='px-3 py-6 text-sm text-muted-foreground'>
                  {t('extracted.notifications.inboxButton.noUnreadNotifications_7b967630')}
                </div>
              ) : (
                inbox.summary.results.map(result => {
                  const notification = inbox.summary.notifications[result.id]
                  if (!notification) return null

                  return (
                    <NotificationRow
                      key={notification.id}
                      notification={notification as NotificationListNotification}
                      hydration={inbox.summary}
                      onOpen={async n => {
                        inbox.setOpen(false)
                        await inbox.handleClickNotification(n as Notification)
                      }}
                      onDelete={inbox.handleDeleteNotification}
                      compact
                    />
                  )
                })
              )}
            </ScrollArea>
            <Separator />
            <div className='p-2'>
              <Button
                type='button'
                variant='ghost'
                className='w-full justify-start'
                onClick={() => {
                  inbox.setOpen(false)
                  push('/my/notifications')
                }}
                data-pw='inbox-view-all-button'
              >
                {t('extracted.notifications.inboxButton.viewAllNotifications_13af64d6')}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
        <TooltipContent>{t('extracted.notifications.inboxButton.inbox_94835ea2')}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
