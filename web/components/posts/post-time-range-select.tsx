'use client'

/**
 * Time range dropdown for post lists. The selection lives in the `time_range` URL param so it
 * survives reloads and sharing; the default range leaves the param out.
 */

import { useFilterForm } from '@/components/shared/filter-form-context'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  DEFAULT_POST_TIME_RANGE,
  POST_TIME_RANGES,
  isPostTimeRange,
  type PostTimeRange,
} from '@/lib/posts/time-range'

interface PostTimeRangeSelectProps {
  /** Ranges offered, in display order. Defaults to every range. */
  preserveDefault?: boolean
  options?: readonly PostTimeRange[]
  /** Overrides the range read from the URL. */
  value?: PostTimeRange
}

export function PostTimeRangeSelect({
  options = POST_TIME_RANGES,
  preserveDefault = false,
  value,
}: PostTimeRangeSelectProps) {
  const t = useTranslations()
  const { params, update } = useFilterForm()
  const labels: Record<PostTimeRange, string> = {
    '1w': t('extracted.posts.postTimeRangeSelect.last7Days'),
    '1m': t('extracted.posts.postTimeRangeSelect.last30Days'),
    '1y': t('extracted.posts.postTimeRangeSelect.lastYear'),
    all: t('extracted.posts.postTimeRangeSelect.allTime'),
  }
  const requested = value ?? params.get('time_range')
  const current = isPostTimeRange(requested) && options.includes(requested) ? requested : undefined
  const selected =
    current ??
    (preserveDefault
      ? options.includes(DEFAULT_POST_TIME_RANGE)
        ? DEFAULT_POST_TIME_RANGE
        : options[0]
      : 'default')

  function select(range: PostTimeRange | 'default') {
    update(
      { time_range: range === 'default' ? undefined : range },
      range === selected ? undefined : ['posts', 'time_range', range],
    )
  }

  return (
    <Select
      value={selected}
      onValueChange={range => select(range as PostTimeRange | 'default')}
    >
      <SelectTrigger
        aria-label={t('extracted.posts.postTimeRangeSelect.label')}
        data-pw='post-time-range-trigger'
        className={`w-32 sm:w-36 ${FILTER_CONTROL_HEIGHT}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {!preserveDefault && (
          <SelectItem
            value='default'
            data-pw='post-time-range-option-default'
          >
            {t('extracted.landingPagesManager.pageList.default_21b111cb')}
          </SelectItem>
        )}
        {options.map(range => (
          <SelectItem
            key={range}
            value={range}
            // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from option code
            data-pw={`post-time-range-option-${range}`}
          >
            {labels[range]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
