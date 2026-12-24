'use client'

import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'
import type { personalLabels } from './personal-eval-labels'
import type { PersonalOptions } from '@/lib/api/client/personal-evals'
import { useTranslations } from '@/lib/i18n/use-translations'

export function PersonalEvalResults({
  runs,
  names,
  queued,
}: {
  runs: PersonalOptions['runs']
  names: ReturnType<typeof personalLabels>
  queued: string
}) {
  const t = useTranslations()
  const labels = {
    queued: t('extracted.communities.personalEvals.queued'),
    running: t('extracted.communities.personalEvals.running'),
    completed: t('extracted.communities.personalEvals.completed'),
    failed: t('extracted.communities.personalEvals.runFailed'),
    cancelled: t('extracted.communities.personalEvals.cancelled'),
  }

  return (
    <>
      {queued && (
        <p>{t('extracted.communities.personalEvals.runId', { id: names.runs.get(queued)! })}</p>
      )}
      {runs.length > 0 && (
        <section className='space-y-2 wrap-anywhere'>
          <h4>{t('extracted.communities.personalEvals.history')}</h4>
          {runs.map(run => (
            <div key={run.id}>
              <p>
                {t('extracted.communities.personalEvals.runId', { id: names.runs.get(run.id)! })} ·{' '}
                {run.model}
              </p>
              <p>
                {labels[run.status]}{' '}
                {t('extracted.communities.personalEvals.totals', {
                  suite: names.suites.get(run.set_id)!,
                  passed: run.passed,
                  failed: run.failed,
                  errors: run.errors,
                })}
              </p>
            </div>
          ))}
        </section>
      )}
    </>
  )
}

export function SuitePreview({
  suite,
  model,
}: {
  suite: PersonalOptions['sets'][number]
  model: string | undefined
}) {
  const t = useTranslations()
  return (
    <>
      <p
        className='whitespace-pre-wrap wrap-anywhere'
        lang=''
        dir='auto'
      >
        {suite.preview}
      </p>
      {model !== suite.production && (
        <p>
          {t('extracted.communities.personalEvals.warning', {
            model,
            production: suite.production,
          })}
        </p>
      )}
    </>
  )
}

export function SuitePages({
  busy,
  cursor,
  load,
}: {
  busy: boolean
  cursor: string | null
  load: (before?: string) => void
}) {
  const t = useTranslations()
  return (
    <div className='flex gap-2'>
      <ListContinuation isShown={cursor !== null}>
        <Button
          disabled={busy}
          variant='outline'
          onClick={() => load(cursor ?? undefined)}
        >
          {t('extracted.communities.personalEvals.older')}
        </Button>
      </ListContinuation>
      <Button
        disabled={busy}
        variant='outline'
        onClick={() => load()}
      >
        {t('extracted.communities.personalEvals.newest')}
      </Button>
    </div>
  )
}
