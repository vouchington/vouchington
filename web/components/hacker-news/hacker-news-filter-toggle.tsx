'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { useId } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useHackerNewsConfig } from './hacker-news-config-context'
import { HACKER_NEWS_FILTER_PARAM } from './hacker-news-filter-param'

/** List filter for "seen or mentioned on Hacker News"; the page maps it to the API filter. */
export function HackerNewsFilterToggle({
  searchKind = 'news',
  boundPostTimeRange = false,
}: {
  searchKind?: 'news' | 'videos' | 'podcast-episodes' | 'posts'
  boundPostTimeRange?: boolean
}) {
  const t = useTranslations()
  const config = useHackerNewsConfig()
  const id = useId()
  const { push } = useRouter()
  const searchParams = useSearchParams()
  const checked = searchParams.get(HACKER_NEWS_FILTER_PARAM) === '1'
  if (!config.references_visible) return null
  const label = t('shared.hackerNews.filterLabel')
  // The browser can paint before the HTML for the checkbox or its label has arrived, and a group
  // that grows then wraps to the next line. An invisible copy of the label, taken from the group's
  // opening tag and indented by the checkbox and gap, gives the group its full size from the start.
  return (
    <div
      className='grid text-sm font-medium before:invisible before:col-start-1 before:row-start-1 before:pl-6 before:content-[attr(data-label)]'
      data-label={label}
    >
      <div className='col-start-1 row-start-1 flex items-center gap-2'>
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={next => {
            const params = new URLSearchParams(searchParams.toString())
            if (next === true) {
              params.set(HACKER_NEWS_FILTER_PARAM, '1')
              if (boundPostTimeRange) params.set('time_range', config.post_time_range_cap)
            } else params.delete(HACKER_NEWS_FILTER_PARAM)
            params.delete('after')
            if ((next === true) !== checked)
              recordFilter(searchKind, HACKER_NEWS_FILTER_PARAM, next === true ? '1' : '0')
            push(`?${params.toString()}`, { scroll: false })
          }}
          data-pw='hacker-news-filter'
        />
        <Label
          htmlFor={id}
          // Half-parsed text starts on the first line instead of being centred and then moving up.
          className='self-start text-sm'
        >
          {label}
        </Label>
      </div>
    </div>
  )
}
