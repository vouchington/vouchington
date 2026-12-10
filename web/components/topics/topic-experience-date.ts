import type { TopicExperienceRow } from './topic-experience-rows'

export function formatTopicExperienceDate(
  row: Pick<TopicExperienceRow, 'occurredOn' | 'monthOnly'>,
  locale: string,
) {
  if (!row.occurredOn) return null
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    ...(row.monthOnly ? {} : { day: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(`${row.occurredOn}T00:00:00Z`))
}
