import Link from 'next/link'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatTopicExperienceDate } from './topic-experience-date'
import {
  topicExperienceOutcomeColor,
  topicExperienceOutcomeLabel,
} from './topic-experience-outcomes'
import type { TopicExperienceRow } from './topic-experience-rows'

export function TopicExperienceTimeline({ rows }: { rows: TopicExperienceRow[] }) {
  const t = useTranslations()
  const locale = useUiLocale()
  const dated = rows
    .flatMap(row => {
      const time = Date.parse(row.occurredOn ?? '')
      return Number.isFinite(time) ? [{ row, time }] : []
    })
    .toSorted((a, b) => a.time - b.time)
  const undated = rows.filter(row => !row.occurredOn)
  const first = dated.at(0)
  const last = dated.at(-1)
  const start = first?.time ?? 0
  const duration = (last?.time ?? 0) - start
  const laneEnds: number[] = []
  const points = dated.map(({ row, time }) => {
    const position = duration > 0 ? 5 + (90 * (time - start)) / duration : 50
    const available = laneEnds.findIndex(end => position - end >= 10)
    const lane = available < 0 ? laneEnds.length : available
    laneEnds[lane] = position
    return { row, position, lane }
  })
  const outcomes = [...new Set(rows.map(row => row.outcome))]
  return (
    <section
      aria-label={t('shared.topicExperiences.timeline')}
      className='space-y-3 rounded-md border p-4'
    >
      <h2 className='font-semibold'>{t('shared.topicExperiences.timeline')}</h2>
      {points.length > 0 && (
        <>
          <div
            className='relative max-h-56 overflow-y-auto border-b'
            style={{ height: laneEnds.length * 28 + 4 }}
          >
            {points.map(({ row, position, lane }) => (
              <div
                key={row.id}
                className='absolute -translate-x-1/2'
                style={{ left: `${position}%`, top: lane * 28 }}
              >
                <TimelineDot row={row} />
              </div>
            ))}
          </div>
          <div className='flex justify-between gap-4 text-xs text-muted-foreground'>
            {first && <span>{formatTopicExperienceDate(first.row, locale)}</span>}
            {last && duration > 0 && <span>{formatTopicExperienceDate(last.row, locale)}</span>}
          </div>
        </>
      )}
      {undated.length > 0 && (
        <div className='flex flex-wrap items-center gap-1 text-sm'>
          <span>{t('shared.topicExperiences.noDate')}</span>
          {undated.map(row => (
            <TimelineDot
              key={row.id}
              row={row}
            />
          ))}
        </div>
      )}
      <ul className='flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground'>
        {outcomes.map(outcome => (
          <li
            key={outcome ?? 'free-form'}
            className='flex items-center gap-1.5'
          >
            <span className={`size-2 rounded-full ${topicExperienceOutcomeColor(outcome)}`} />
            {topicExperienceOutcomeLabel(outcome, t)}
          </li>
        ))}
      </ul>
    </section>
  )
}

function TimelineDot({ row }: { row: TopicExperienceRow }) {
  const t = useTranslations()
  const locale = useUiLocale()
  const label = [
    row.title || t('shared.topicExperiences.untitled'),
    topicExperienceOutcomeLabel(row.outcome, t),
    formatTopicExperienceDate(row, locale) ?? t('shared.topicExperiences.noDate'),
  ].join(' · ')
  return (
    <Link
      href={row.href}
      prefetch={false}
      aria-label={label}
      title={label}
      className='grid size-7 place-items-center rounded-full'
    >
      <span className={`size-3 rounded-full ${topicExperienceOutcomeColor(row.outcome)}`} />
    </Link>
  )
}
