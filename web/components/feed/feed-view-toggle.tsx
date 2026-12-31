'use client'

import { ViewModeDropdown } from '@/components/shared/view-mode-dropdown'
import { useFeedStyle } from '@/lib/preferences/use-feed-style'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useNewsReadingView } from '@/lib/preferences/use-news-reading-view'
import type { FeedStyle } from '@/lib/preferences/shared'

export function FeedViewToggle({ inline }: { inline?: boolean }) {
  const { feedStyle, setFeedStyle } = useFeedStyle()
  const t = useTranslations()
  const setInline = useNewsReadingView(inline)

  return (
    <ViewModeDropdown<FeedStyle | 'inline'>
      value={inline ? 'inline' : feedStyle}
      onValueChange={value => {
        if (value !== 'inline') setFeedStyle(value)
        setInline(value === 'inline')
      }}
      dataPw='feed-view-toggle-trigger'
      options={[
        {
          label: t('extracted.feed.feedViewToggle.card_be3702e3'),
          value: 'summary',
          icon: 'card',
          dataPw: 'feed-view-toggle-summary',
        },
        {
          label: t('extracted.feed.feedViewToggle.compact_99452646'),
          value: 'compact',
          icon: 'compact',
          dataPw: 'feed-view-toggle-compact',
        },
        ...(inline === undefined
          ? []
          : [
              {
                label: t('shared.newsReadingView.inline'),
                value: 'inline' as const,
                icon: 'compact' as const,
                dataPw: 'feed-view-toggle-inline',
              },
            ]),
      ]}
    />
  )
}
