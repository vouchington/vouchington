'use client'

import { formatPublicCount } from '@/lib/utils/format-public-count'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { Users, Star } from 'lucide-react'
import { calculateWeightedAverage } from '@vouchington/utils/format'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Topic, TopicMetrics } from '@/types/topics'

interface TopicCardMetricsProps {
  topic: Pick<Topic, 'should_allow_reviews'>
  countsAreMinimum?: boolean
  metrics?: Pick<TopicMetrics, 'ratings' | 'bookmarks'>
}

export function TopicCardMetrics({
  topic,
  metrics,
  countsAreMinimum = false,
}: TopicCardMetricsProps) {
  const uiLocale = useUiLocale()
  const t = useTranslations()
  const averageRating = metrics?.ratings ? calculateWeightedAverage(metrics.ratings.count) : null
  const followerCount = metrics?.bookmarks.follow || 0
  const reviewCount = metrics?.ratings
    ? Object.values(metrics.ratings.count).reduce((sum, count) => sum + count, 0)
    : 0

  return (
    <div className='mt-2 flex items-center gap-4 text-sm text-muted-foreground'>
      {/* Average rating — hidden for topics that don't allow reviews */}
      {topic.should_allow_reviews && averageRating !== null && (
        <div className='flex items-center gap-1'>
          <Star className='h-4 w-4 fill-yellow-400 text-yellow-400' />
          <span>{averageRating.toFixed(1)}</span>
        </div>
      )}

      {/* Review count — hidden for topics that don't allow reviews */}
      {topic.should_allow_reviews && reviewCount > 0 && (
        <span>
          {t('shared.countLabel.formatted', {
            count: reviewCount,
            formattedCount: formatPublicCount(reviewCount, countsAreMinimum, uiLocale),
            unit: 'review',
          })}
        </span>
      )}

      {/* Follower count */}
      {followerCount > 0 && (
        <div className='flex items-center gap-1'>
          <Users className='h-4 w-4' />
          <span>
            {t('extracted.topics.topicCardMetrics.followerCount', {
              count: followerCount,
              formattedCount: formatPublicCount(followerCount, countsAreMinimum, uiLocale),
            })}
          </span>
        </div>
      )}
    </div>
  )
}
