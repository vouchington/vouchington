'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { unsubscribeEmailToken } from '@/lib/api/client/my'
import onError, { onSuccess } from '@/lib/on-error'

export function UnsubscribeForm({ token }: { token: string }) {
  const t = useTranslations()
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  async function submit() {
    if (!token || loading || done) return
    setLoading(true)
    try {
      await unsubscribeEmailToken(token)
      setDone(true)
      onSuccess(t('shared.unsubscribeEmail.done'))
    } catch (err) {
      onError(err, {
        fallback: t('shared.unsubscribeEmail.error'),
        tags: { form: 'public-email-unsubscribe' },
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className='space-y-4'>
      {!token && (
        <p
          className='text-destructive text-sm'
          role='alert'
        >
          {t('shared.unsubscribeEmail.invalid')}
        </p>
      )}
      <Button
        type='button'
        disabled={!token || loading || done}
        data-pw='public-email-unsubscribe-button'
        onClick={() => {
          void submit()
        }}
      >
        {done
          ? t('shared.unsubscribeEmail.done')
          : loading
            ? t('shared.unsubscribeEmail.busy')
            : t('shared.unsubscribeEmail.action')}
      </Button>
    </div>
  )
}
