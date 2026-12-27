'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { UseTurnstileTokenReturn } from '@/hooks/use-turnstile-token'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { useTranslations } from '@/lib/i18n/use-translations'

function returnFocusOnRemoval(button: HTMLButtonElement | null) {
  if (!button) return
  return () => {
    if (document.activeElement !== button) return
    const field = button.closest<HTMLElement>('[data-turnstile-field]')
    queueMicrotask(() => focusIfLost(field))
  }
}

interface TurnstileFieldProps {
  turnstile: UseTurnstileTokenReturn
}

/**
 * Renders the Cloudflare Turnstile widget container plus an inline error message.
 * Pair with {@link useTurnstileToken}, which owns the token state and the callback
 * ref rendered here. Used by every content-creation form so the widget markup and
 * error copy stay consistent.
 */
export function TurnstileField({ turnstile }: TurnstileFieldProps) {
  const t = useTranslations()
  const { containerRef, isError, alwaysApprove } = turnstile
  const [delayed, setDelayed] = useState(false)
  const waiting = !alwaysApprove && !turnstile.token
  useEffect(() => {
    if (!waiting || delayed || isError) return
    const timer = window.setTimeout(() => setDelayed(true), 8000)
    return () => window.clearTimeout(timer)
  }, [waiting, delayed, isError])

  if (!waiting && delayed) setDelayed(false)
  if (alwaysApprove) return null
  return (
    <div
      data-turnstile-field
      tabIndex={-1}
      className='space-y-1'
    >
      <div
        key={turnstile.widgetKey}
        ref={containerRef}
        data-pw='turnstile-container'
      />
      {waiting && (isError || delayed) && (
        <div className='text-sm'>
          <output>{t('extracted.shared.turnstileField.verificationPending')}</output>
          <Button
            ref={returnFocusOnRemoval}
            type='button'
            variant='link'
            size='sm'
            onClick={() => {
              setDelayed(false)
              turnstile.reset()
            }}
          >
            {t('extracted.app.error.tryAgain_d8b8392e')}
          </Button>
        </div>
      )}
    </div>
  )
}
