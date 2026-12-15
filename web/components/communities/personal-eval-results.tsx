'use client'

import type { PersonalOptions } from '@/lib/api/client/personal-evals'
import { useTranslations } from '@/lib/i18n/use-translations'

export function PersonalEvalResults({ runs }: { runs: PersonalOptions['runs'] }) {
  const t = useTranslations()
  const labels = {
    queued: t('extracted.communities.personalEvals.queued'),
    running: t('extracted.communities.personalEvals.running'),
    completed: t('extracted.communities.personalEvals.completed'),
    failed: t('extracted.communities.personalEvals.runFailed'),
    cancelled: t('extracted.communities.personalEvals.cancelled'),
  }
  if (!runs.length) return null
  return (
    <section className='space-y-2 wrap-anywhere'>
      <h4>{t('extracted.communities.personalEvals.history')}</h4>
      {runs.map(run => (
        <div key={run.id}>
          <p>
            {t('extracted.communities.personalEvals.runId', { id: run.reference })} · {run.model}
          </p>
          <p>
            {labels[run.status]}{' '}
            {t('extracted.communities.personalEvals.totals', {
              suite: run.label.trim() || t('extracted.communities.personalEvals.unnamed'),
              passed: run.passed,
              failed: run.failed,
              errors: run.errors,
            })}
          </p>
        </div>
      ))}
    </section>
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

export function SuiteRunLabel({ label }: { label: string }) {
  const t = useTranslations()
  return t('extracted.communities.personalEvals.run', {
    number: label.trim() || t('extracted.communities.personalEvals.unnamed'),
  })
}
