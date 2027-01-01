'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { EntityActionIcons } from './entity-action-icons'
import onError from '@/lib/on-error'
import { useReadBookmark, type ReadEntity } from './use-read-bookmark'

export function OpenedReadBookmark({
  type,
  id,
  initialRead,
}: {
  type: ReadEntity
  id: string
  initialRead: boolean
}) {
  const t = useTranslations()
  const { read, setRead, isAuthenticated } = useReadBookmark(type, id, initialRead)
  const markOpened = useEffectEvent(() => {
    setRead(true).catch((err: unknown) =>
      onError(err, {
        fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
      }),
    )
  })
  useEffect(() => {
    if (isAuthenticated) markOpened()
  }, [id, type, isAuthenticated])
  return (
    <MarkUnreadButton
      read={read}
      onClear={() => setRead(false)}
    />
  )
}

export function MarkUnreadButton({
  read,
  onClear,
}: {
  read: boolean
  onClear: () => Promise<void>
}) {
  const t = useTranslations()
  const [clearing, setClearing] = useState(false)
  if (!read) return null
  const label = t('shared.readBookmark.markUnread')
  const Icon = EntityActionIcons.markUnread
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type='button'
            size='sm'
            variant='ghost'
            aria-label={label}
            loading={clearing}
            onClick={async () => {
              setClearing(true)
              try {
                await onClear()
              } catch (err) {
                onError(err, {
                  fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
                })
              } finally {
                setClearing(false)
              }
            }}
            data-pw='mark-unread'
            className='h-auto min-h-11 min-w-11 shrink-0 px-1.5 py-1 text-muted-foreground'
          >
            <Icon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
