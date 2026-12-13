import Link from 'next/link'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import type { Translator } from '@ts-shared/ui-messages'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { ExperienceSeriesLinks } from './experience-series-links'
import { PostContentText } from './post-content-text'

export function ReviewLinkedExperiences({
  experiences,
  t,
}: {
  experiences: ReviewLinkedExperience[] | undefined
  t: Translator
}) {
  if (!experiences?.length) return null
  const untitled = t('extracted.posts.reviewLinkedExperiences.untitled')
  const displayed = new Set(experiences.map(experience => experience.id))
  const linkedExperiences = experiences.map(experience => ({
    ...experience,
    series: (experience.series_preview ?? []).filter(member => {
      if (displayed.has(member.id)) return false
      displayed.add(member.id)
      return true
    }),
  }))
  return (
    <section className='space-y-2'>
      <h2 className='font-medium'>{t('extracted.posts.reviewLinkedExperiences.title')}</h2>
      <ul className='list-disc space-y-1 ps-5'>
        {linkedExperiences.map(experience => (
          <li key={experience.id}>
            <PostContentText
              as={Link}
              href={getCanonicalPostPath({ id: experience.id, post_type: 'experience' })}
              className='underline'
              content={{
                text: experience.title,
                lingua_rs_detected_language: experience.lingua_rs_detected_language,
              }}
              fallback={untitled}
            />
            <ExperienceSeriesLinks
              label={t('shared.experienceSeries.latest')}
              untitled={untitled}
              members={experience.series}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
