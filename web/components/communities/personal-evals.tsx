'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/lib/i18n/use-translations'
import { personalEvals, type PersonalOptions } from '@/lib/api/client/personal-evals'

export function PersonalEvals({ slug }: { slug: string }) {
  const t = useTranslations()
  const api = personalEvals(slug)
  const [options, setOptions] = useState<PersonalOptions>()
  const [notice, setNotice] = useState('')
  const [busy, start] = useTransition()
  function perform(action?: () => Promise<unknown>, message = '') {
    if (busy) return
    start(async () => {
      setNotice('')
      try {
        if (action) await action()
        setOptions(await api.load())
        setNotice(message)
      } catch {
        setNotice(t('extracted.communities.personalEvals.failed'))
      }
    })
  }
  return (
    <section className='space-y-3'>
      {!options ? (
        <Button
          disabled={busy}
          onClick={() => perform()}
        >
          {t('extracted.communities.personalEvals.title')}
        </Button>
      ) : (
        <>
          <h3 className='font-semibold'>{t('extracted.communities.personalEvals.title')}</h3>
          <p>{t('extracted.communities.personalEvals.disclosure')}</p>
          <form
            className='flex flex-wrap gap-2'
            onSubmit={event => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              const provider = data.get('provider')
              const key = data.get('credential')
              if (typeof provider !== 'string' || typeof key !== 'string') return
              event.currentTarget.reset()
              perform(() => api.save(provider, key), t('extracted.communities.personalEvals.saved'))
            }}
          >
            <select
              name='provider'
              aria-label={t('extracted.communities.personalEvals.provider')}
              disabled={busy}
            >
              <option value='anthropic'>Anthropic</option>
              <option value='openai'>OpenAI</option>
              <option value='gemini'>Gemini</option>
            </select>
            <Input
              name='credential'
              type='password'
              autoComplete='new-password'
              required
              minLength={12}
              maxLength={512}
              disabled={busy}
              aria-label={t('extracted.communities.personalEvals.key')}
            />
            <Button
              type='submit'
              disabled={busy}
            >
              {t('extracted.communities.personalEvals.save')}
            </Button>
          </form>
          {options.keys.map(key => {
            const model = options.models[key.provider]
            return (
              <div
                key={key.id}
                className='space-y-2'
              >
                <p>
                  {model} · ••••{key.last_four}
                </p>
                <Button
                  disabled={busy}
                  variant='outline'
                  onClick={() => perform(() => api.remove(key.id))}
                >
                  {t('extracted.communities.personalEvals.remove')}
                </Button>
                {options.sets.map((set, index) => (
                  <div key={set.id}>
                    {model !== set.production && (
                      <p>
                        {t('extracted.communities.personalEvals.warning', {
                          model,
                          production: set.production,
                        })}
                      </p>
                    )}
                    <Button
                      disabled={busy}
                      onClick={() =>
                        perform(
                          () => api.run(set.id, key.id),
                          t('extracted.communities.personalEvals.queued'),
                        )
                      }
                    >
                      {t('extracted.communities.personalEvals.run', { number: index + 1 })}
                    </Button>
                  </div>
                ))}
                {!options.sets.length && <p>{t('extracted.communities.personalEvals.empty')}</p>}
              </div>
            )
          })}
        </>
      )}
      <output>{notice}</output>
    </section>
  )
}
