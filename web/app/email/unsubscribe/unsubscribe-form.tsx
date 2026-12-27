'use client'

import Link from 'next/link'
import { unsubscribeRequestError, type EmailCategory } from '@/lib/api/email-unsubscribe'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { unsubscribeEmailToken } from '@/lib/api/client/my'
import onError, { onSuccess } from '@/lib/on-error'

export function UnsubscribeForm({
  token,
  category,
}: {
  token: string
  category: EmailCategory | null
}) {
  const t = useTranslations()
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  const description = {
    community_digest: done
      ? t('shared.unsubscribeEmail.communityStopped')
      : t('shared.unsubscribeEmail.community'),
    news_digest: done
      ? t('shared.unsubscribeEmail.newsStopped')
      : t('shared.unsubscribeEmail.news'),
    outcome_emails: done
      ? t('shared.unsubscribeEmail.suggestionsStopped')
      : t('shared.unsubscribeEmail.suggestions'),
  }

  async function submit() {
    if (!token || loading || done) return
    setLoading(true)
    try {
      await unsubscribeEmailToken(token)
      setDone(true)
      onSuccess(t('shared.unsubscribeEmail.done'))
    } catch (err) {
      onError(unsubscribeRequestError(err), {
        fallback: t('shared.unsubscribeEmail.error'),
        useServerMessage: false,
        tags: { form: 'public-email-unsubscribe' },
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className='space-y-4'>
      {category ? (
        <output className='block text-muted-foreground'>{description[category]}</output>
      ) : (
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
      <p>
        <Link
          className='underline'
          href='/my/notification-settings'
          referrerPolicy='no-referrer'
          prefetch={false}
        >
          {t('shared.pageTitle.notificationSettings')}
        </Link>
      </p>
    </div>
  )
}
