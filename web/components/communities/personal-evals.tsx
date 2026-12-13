'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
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
            <Select
              name='provider'
              defaultValue='anthropic'
              disabled={busy}
            >
              <SelectTrigger aria-label={t('extracted.communities.personalEvals.provider')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='anthropic'>Anthropic</SelectItem>
                <SelectItem value='openai'>OpenAI</SelectItem>
                <SelectItem value='gemini'>Gemini</SelectItem>
              </SelectContent>
            </Select>{' '}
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
          <form
            className='space-y-2'
            onSubmit={event => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              const rule = data.get('rule')
              const sample = data.get('sample')
              if (typeof rule !== 'string' || typeof sample !== 'string') return
              const form = event.currentTarget
              perform(async () => {
                await api.create(rule, sample, data.has('matches'))
                form.reset()
              }, t('extracted.communities.personalEvals.created'))
            }}
          >
            <label>
              {t('extracted.communities.personalEvals.rule')}
              <Textarea
                name='rule'
                required
                maxLength={10000}
                disabled={busy}
              />
            </label>
            <label>
              {t('extracted.communities.personalEvals.sample')}
              <Textarea
                name='sample'
                required
                maxLength={10000}
                disabled={busy}
              />
            </label>
            <label className='flex items-center gap-2'>
              <Checkbox
                name='matches'
                disabled={busy}
              />
              {t('extracted.communities.personalEvals.matches')}
            </label>
            <Button
              type='submit'
              disabled={busy}
            >
              {t('extracted.communities.personalEvals.create')}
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
