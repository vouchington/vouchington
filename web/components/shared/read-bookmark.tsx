'use client'

import { useEffect, useEffectEvent } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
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
  if (!read) return null
  return (
    <Button
      type='button'
      size='sm'
      variant='ghost'
      onClick={async () => {
        await onClear()
      }}
      data-pw='mark-unread'
    >
      {t('shared.readBookmark.markUnread')}
    </Button>
  )
}
