import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import { BookOpen, Globe, Database, MessageSquare } from 'lucide-react'
import { formatCompactNumber } from '@ts-shared/utils'
import type { PlatformStatsViewModel } from '@/lib/view-models/homepage-view-models'

interface PlatformStatsBarProps {
  t: Translator
  uiLocale: string
  data: PlatformStatsViewModel | null
}

const VISIBILITY_THRESHOLD = 5

interface StatItemProps {
  icon: React.ReactNode
  label: MessageKey
  value: number
}

export function PlatformStatsBar({ data, t, uiLocale }: PlatformStatsBarProps) {
  if (!data) return null

  const stats: StatItemProps[] = [
    {
      icon: <Database className='h-4 w-4' />,
      label: 'extracted.home.platformStatsBar.experiences_1da65e3a',
      value: data.experience_count,
    },
    {
      icon: <BookOpen className='h-4 w-4' />,
      label: 'extracted.home.platformStatsBar.topics_e22820fc',
      value: data.topic_count,
    },
    {
      icon: <MessageSquare className='h-4 w-4' />,
      label: 'extracted.home.platformStatsBar.reviews_84cb7871',
      value: data.review_count,
    },
    {
      icon: <Globe className='h-4 w-4' />,
      label: 'extracted.home.platformStatsBar.trustedDomains_4000aeb2',
      value: data.hostname_count,
    },
  ]

  const visibleStats = stats.filter(s => s.value >= VISIBILITY_THRESHOLD)
  if (visibleStats.length === 0) return null

  return (
    <div className='flex flex-wrap gap-x-6 gap-y-2 rounded-lg border bg-muted/50 p-4'>
      {visibleStats.map(stat => (
        <div
          key={stat.label}
          className='flex items-center gap-2 text-sm text-muted-foreground'
        >
          {stat.icon}
          <span className='font-semibold text-foreground'>
            {formatCompactNumber(stat.value, uiLocale)}
          </span>
          <span>{t(stat.label)}</span>
        </div>
      ))}
    </div>
  )
}
