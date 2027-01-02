import { formatPublicCount } from '@/lib/utils/format-public-count'
import type { NumberFormatLocale } from '@ts-shared/utils/format'
import Link from 'next/link'
import { topicHref } from '@/lib/links/entity-href'
import type { Topic, TopicMetrics } from '@/types/topics'
import type { Translator } from '@ts-shared/ui-messages'

interface TopicLinksProps {
  topic: Topic
  countsAreMinimum?: boolean
  uiLocale?: NumberFormatLocale
  metrics?: TopicMetrics
  t: Translator
}

export function TopicLinks({
  topic,
  metrics,
  countsAreMinimum = false,
  uiLocale,
  t,
}: TopicLinksProps) {
  const links = [
    {
      label: t('extracted.compare.topicLinks.reviews_84cb7871'),
      href: topicHref(topic, 'reviews'),
      count: metrics?.count?.reviews ?? 0,
    },
    {
      label: t('extracted.compare.topicLinks.discussions_60157cfc'),
      href: topicHref(topic, 'posts'),
      count: metrics?.count?.discussions ?? 0,
    },
    {
      label: t('extracted.compare.topicLinks.experiences_1da65e3a'),
      href: topicHref(topic, 'experiences'),
      count: metrics?.count?.['experiences'] ?? 0,
    },
  ].filter(l => l.count > 0)

  return (
    <div className='rounded-md border bg-card px-4 py-2 sm:py-4'>
      <h3 className='font-semibold'>{topic.name}</h3>
      {links.length > 0 ? (
        <ul className='mt-2 space-y-1'>
          {links.map(link => (
            <li key={link.href}>
              <Link
                href={link.href}
                prefetch={false}
                className='text-sm text-primary hover:underline'
              >
                {link.label} ({formatPublicCount(link.count, countsAreMinimum, uiLocale)})
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className='mt-2 text-sm text-muted-foreground'>
          {t('extracted.compare.topicLinks.noContentYet_6e0c3ebb')}
        </p>
      )}
    </div>
  )
}
