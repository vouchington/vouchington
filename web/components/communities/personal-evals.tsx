'use client'

import { PersonalEvalResults } from './personal-eval-results'
import onError, { onSuccess } from '@/lib/on-error'
import { ApiError, isExpectedApiError } from '@vouchington/api-client'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { CustomEvalSuite } from './custom-eval-suite'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/lib/i18n/use-translations'
import { eligibleSets, personalEvals, type PersonalOptions } from '@/lib/api/client/personal-evals'

export function PersonalEvals({ slug }: { slug: string }) {
  const t = useTranslations()
  const api = personalEvals(slug)
  const [options, setOptions] = useState<PersonalOptions>()
  const [notice, setNotice] = useState('')
  const [busy, start] = useTransition()
  const [readError, setReadError] = useState('')
  const [runId, setRunId] = useState('')
  async function reload(before?: string) {
    setReadError('')
    try {
      const page = await api.load(before)
      setOptions({ ...page, sets: eligibleSets(page.sets) })
    } catch (err) {
      const fallback = t('extracted.communities.personalEvals.refreshFailed')
      setReadError(onError(err, { fallback }))
    }
  }
  function perform(action: () => Promise<unknown>, message: string) {
    if (busy) return
    start(async () => {
      setNotice('')
      setRunId('')
      setReadError('')
      try {
        await action()
      } catch (err) {
        const fallback = t('extracted.communities.personalEvals.failed')
        // Never forward a transport exception that may carry the submitted form.
        const safe = isExpectedApiError(err) ? err : new Error('Personal eval action failed')
        const status = err instanceof ApiError ? err.status : undefined
        setNotice(onError(safe, { fallback, extra: { status } }))
        return
      }
      setNotice(message)
      onSuccess(message)
      await reload()
    })
  }
  return (
    <section className='space-y-3'>
      {!options ? (
        <Button
          disabled={busy}
          onClick={() => start(() => reload())}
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
            </Select>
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
          <CustomEvalSuite
            busy={busy}
            create={(rule, text, matches, form) =>
              perform(async () => {
                await api.create(rule, text, matches)
                form.reset()
              }, t('extracted.communities.personalEvals.created'))
            }
          />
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
                  onClick={() =>
                    perform(
                      () => api.remove(key.id),
                      t('extracted.communities.personalEvals.removed'),
                    )
                  }
                >
                  {t('extracted.communities.personalEvals.remove')}
                </Button>
                {options.sets.map(set => (
                  <div key={set.id}>
                    <p className='whitespace-pre-wrap wrap-anywhere'>{set.preview}</p>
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
                          async () => setRunId((await api.run(set.id, key.id)).id),
                          t('extracted.communities.personalEvals.queued'),
                        )
                      }
                    >
                      {t('extracted.communities.personalEvals.run', { number: set.id.slice(-12) })}
                    </Button>
                  </div>
                ))}
                {!options.sets.length && <p>{t('extracted.communities.personalEvals.empty')}</p>}
              </div>
            )
          })}
          <div className='flex gap-2'>
            {options.next_cursor && (
              <Button
                disabled={busy}
                variant='outline'
                onClick={() => start(() => reload(options.next_cursor ?? undefined))}
              >
                {t('extracted.communities.personalEvals.older')}
              </Button>
            )}
            <Button
              disabled={busy}
              variant='outline'
              onClick={() => start(() => reload())}
            >
              {t('extracted.communities.personalEvals.newest')}
            </Button>
          </div>
        </>
      )}
      <output>{notice}</output>
      {runId && <p>{t('extracted.communities.personalEvals.runId', { id: runId })}</p>}
      {readError && <p role='alert'>{readError}</p>}
      {options && <PersonalEvalResults runs={options.runs} />}
    </section>
  )
}
