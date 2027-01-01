'use client'

import { Search } from 'lucide-react'
import { TooltipButton } from '@/components/ui/_button-tooltip'
import { cn } from '@/lib/utils'
import { FILTER_CONTROL_HEIGHT } from './filter-control-height'

/**
 * The square icon button that submits a search form. It sits right after the controls it submits:
 * beside the field when the other filters apply at once, or last when it submits those too.
 */
export function SearchSubmitButton({
  label,
  'data-pw': dataPw = 'search-submit-button',
}: {
  label: string
  'data-pw'?: string
}) {
  return (
    <TooltipButton
      type='submit'
      size='icon'
      aria-label={label}
      tooltip={label}
      data-pw={dataPw}
      className={cn('w-11 shrink-0 sm:w-9', FILTER_CONTROL_HEIGHT)}
    >
      <Search className='h-4 w-4' />
    </TooltipButton>
  )
}
