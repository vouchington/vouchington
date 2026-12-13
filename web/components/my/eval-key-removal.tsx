'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { removeEvalKey, type PersonalOptions } from '@/lib/api/client/personal-evals'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'

export function EvalKeyRemoval({ initialKeys }: { initialKeys: PersonalOptions['keys'] }) {
  const t = useTranslations()
  const [keys, setKeys] = useState(initialKeys)
  const [busy, start] = useTransition()
  if (!keys.length) return null
  function remove(id: string) {
    start(async () => {
      try {
        await removeEvalKey(id)
        setKeys(previous => previous.filter(key => key.id !== id))
        onSuccess(t('extracted.communities.personalEvals.removed'))
      } catch (err) {
        onError(err, { fallback: t('extracted.communities.personalEvals.failed') })
      }
    })
  }
  return (
    <section className='space-y-3'>
      <h2 className='font-semibold'>{t('extracted.communities.personalEvals.title')}</h2>
      {keys.map(key => (
        <div
          key={key.id}
          className='flex items-center justify-between gap-3'
        >
          <span id={key.id}>
            {key.provider} · ••••{key.last_four}
          </span>
          <Button
            aria-describedby={key.id}
            variant='outline'
            disabled={busy}
            onClick={() => remove(key.id)}
          >
            {t('extracted.communities.personalEvals.remove')}
          </Button>
        </div>
      ))}
    </section>
  )
}
