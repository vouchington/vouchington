'use client'

import { PersonalEvalResults, SuitePreview, SuitePages } from './personal-eval-results'
import { personalLabels } from './personal-eval-labels'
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
import * as personal from '@/lib/api/client/personal-evals'

export function PersonalEvals({ slug }: { slug: string }) {
  const t = useTranslations()
  const api = personal.personalEvals(slug)
  const [options, setOptions] = useState<personal.PersonalOptions>()
  const [notice, setNotice] = useState('')
  const [busy, start] = useTransition()
  const [readError, setReadError] = useState('')
  const [queued, setQueued] = useState('')
  const names = personalLabels(options, queued, t('extracted.communities.personalEvals.unnamed'))
  async function reload(before?: string) {
    setReadError('')
    try {
      setOptions(await api.load(before))
    } catch (err) {
      const fallback = t('extracted.communities.personalEvals.refreshFailed')
      setReadError(onError(err, { fallback }))
    }
  }
  function perform(action: () => Promise<unknown>, message: string) {
    if (busy) return
    start(async () => {
      setNotice('')
      setQueued('')
      setReadError('')
      try {
        await action()
      } catch (err) {
        // Never forward a transport exception that may carry the submitted form.
        const safe = isExpectedApiError(err) ? err : new Error('Personal eval action failed')
        const status = err instanceof ApiError ? err.status : undefined
        const fallback =
          status === 503
            ? t('extracted.communities.personalEvals.unavailable')
            : t('extracted.communities.personalEvals.failed')
        const displayMessageByCode = {
          EVAL_CASES_RULE_ACTION_CHANGED: t('evals.casesRuleActionChanged'),
        }
        setNotice(onError(safe, { fallback, displayMessageByCode, extra: { status } }))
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
              defaultValue='openai'
              disabled={busy}
            >
              <SelectTrigger aria-label={t('extracted.communities.personalEvals.provider')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='openrouter'>OpenRouter</SelectItem>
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
            create={(rule, text, matches, automodAction, form) =>
              perform(async () => {
                await api.create(rule, text, matches, automodAction)
                form.reset()
              }, t('extracted.communities.personalEvals.created'))
            }
          />
          {options.keys.map(key => {
            const model = options.models[key.provider]
            const sets = personal.setsForKey(options.sets, key.provider)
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
                {sets.map(set => (
                  <div key={set.id}>
                    <SuitePreview
                      suite={set}
                      model={model}
                    />
                    <Button
                      disabled={busy}
                      onClick={() =>
                        perform(
                          async () => setQueued((await api.run(set.id, key.id)).id),
                          t('extracted.communities.personalEvals.queued'),
                        )
                      }
                    >
                      {t('extracted.communities.personalEvals.run', {
                        number: names.suites.get(set.id)!,
                      })}
                    </Button>
                  </div>
                ))}
                {!options.sets.length && <p>{t('extracted.communities.personalEvals.empty')}</p>}
              </div>
            )
          })}
          <SuitePages
            busy={busy}
            cursor={options.next_cursor}
            load={before => start(() => reload(before))}
          />
        </>
      )}
      {notice && <p>{notice}</p>}
      {readError && <p>{readError}</p>}
      {options && (
        <PersonalEvalResults
          runs={options.runs}
          names={names}
          queued={queued}
        />
      )}
    </section>
  )
}
