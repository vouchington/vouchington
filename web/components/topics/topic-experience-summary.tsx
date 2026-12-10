import type { getTranslations } from '@/lib/i18n/get-translations'
import { formatNumber, type NumberFormatLocale } from '@ts-shared/utils/format'
import {
  topicExperienceOutcomeColor,
  topicExperienceOutcomeLabel,
} from './topic-experience-outcomes'

export function TopicExperienceSummary({
  summary,
  locale,
  t,
}: {
  summary: { outcome_counts: Record<string, number>; free_form_count: number }
  locale: NumberFormatLocale
  t: Awaited<ReturnType<typeof getTranslations>>
}) {
  const counts: [string | null, number][] = Object.entries(summary.outcome_counts)
  if (summary.free_form_count > 0) counts.push([null, summary.free_form_count])
  if (counts.length === 0) return null
  counts.sort((a, b) => b[1] - a[1] || (a[0] ?? '').localeCompare(b[0] ?? '', locale))

  return (
    <section
      aria-label={t('shared.topicExperiences.summary')}
      className='space-y-3 rounded-md border p-4'
    >
      <h2 className='font-semibold'>{t('shared.topicExperiences.summary')}</h2>
      <dl className='flex flex-wrap gap-x-6 gap-y-2'>
        {counts.map(([outcome, count]) => (
          <div
            key={outcome ?? 'free-form'}
            className='flex items-center gap-2 text-sm'
          >
            <span
              className={`size-2 rounded-full ${topicExperienceOutcomeColor(outcome)}`}
              aria-hidden
            />
            <dt>{topicExperienceOutcomeLabel(outcome, t)}</dt>
            <dd className='font-semibold tabular-nums'>{formatNumber(count, locale)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
