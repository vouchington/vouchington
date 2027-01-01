'use client'

import { useState } from 'react'
import { Button, type ButtonProps } from '@/components/ui/button'
import { getEntityBookmarks } from '@/lib/api/client/bookmarks'
import { useTranslations } from '@/lib/i18n/use-translations'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import onError from '@/lib/on-error'

interface Props {
  userId: string
  size: ButtonProps['size']
  onConfirmed: (blocked: boolean) => void
}

export function RetryBlockRead({ userId, size, onConfirmed }: Props) {
  const t = useTranslations()
  const [pending, setPending] = useState(false)

  async function check() {
    if (pending) return
    setPending(true)
    try {
      const { bookmarks } = await getEntityBookmarks('user', userId)
      onConfirmed(bookmarks.block === true)
    } catch (err) {
      onError(err, { fallback: t('shared.blockUnconfirmed'), tags: { action: 'retry-block-read' } })
    } finally {
      setPending(false)
    }
  }

  return (
    <Button
      type='button'
      ref={focusIfLost}
      data-pw='user-block-retry-button'
      size={size}
      variant='outline'
      loading={pending}
      disabled={pending}
      onClick={check}
    >
      {t('shared.blockUnconfirmed')}
    </Button>
  )
}
