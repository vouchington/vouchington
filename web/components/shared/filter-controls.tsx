'use client'

import { useState, type ReactNode } from 'react'
import { ListFilterIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'
import { FILTER_CONTROL_HEIGHT } from './filter-control-height'

export interface ListFilter {
  /** The address parameter the control changes through `useFilterForm`. */
  param: string
  /** Shown beside the control in the filter menu, unless the control shows its own label. */
  label?: string
  control: ReactNode
}

export interface FilterControl {
  key: string
  /** Shown beside the control in the menu. Leave it out when the control shows its own label. */
  label?: string
  /** Whether the filter differs from its default, for the count on the menu button. */
  active: boolean
  control: ReactNode
}

/**
 * The filters of a search form, between its field and its submit button. Two or more share a menu,
 * so the form stays on one row. A single one is shown directly from `sm` up.
 */
export function FilterControls({
  filters,
  onSubmit,
}: {
  filters: FilterControl[]
  onSubmit: () => void
}) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  if (filters.length === 0) return null

  const label = t('shared.filterMenu.filters')
  const activeCount = filters.filter(filter => filter.active).length
  const single = filters.length === 1
  return (
    <>
      {/* Not while the menu is open: it holds the same control. */}
      {single && !open ? (
        <div className='hidden shrink-0 sm:flex'>{filters[0]!.control}</div>
      ) : null}
      <Popover
        open={open}
        onOpenChange={setOpen}
      >
        <PopoverTrigger asChild>
          <Button
            type='button'
            variant='outline'
            className={cn(
              'relative min-w-11 shrink-0 gap-2 px-3 font-normal',
              single && 'sm:hidden',
              FILTER_CONTROL_HEIGHT,
            )}
            data-pw='filter-menu-trigger'
          >
            <ListFilterIcon className='h-4 w-4' />
            <span className='sr-only sm:not-sr-only'>{label}</span>{' '}
            {activeCount > 0 ? (
              <span className='absolute -right-1.5 -top-1.5 rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground sm:static'>
                {activeCount}
              </span>
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align='end'
          collisionPadding={16}
          aria-label={label}
          className='grid w-80 max-w-[calc(100vw-2rem)] gap-3'
          data-pw='filter-menu'
        >
          {filters.map(filter => (
            <div
              key={filter.key}
              className='flex items-center justify-between gap-3 text-sm'
            >
              {filter.label ? <span aria-hidden>{filter.label}</span> : null}
              <div
                className={cn(
                  '[&_[data-label]]:w-full [&_button[role=combobox]]:w-full',
                  filter.label ? 'w-2/3 shrink-0' : 'w-full',
                )}
              >
                {filter.control}
              </div>
            </div>
          ))}
          <Button
            type='button'
            className={FILTER_CONTROL_HEIGHT}
            onClick={() => {
              setOpen(false)
              onSubmit()
            }}
            data-pw='filter-menu-submit'
          >
            {t('extracted.shared.listFilters.search_49c266ba')}
          </Button>
        </PopoverContent>
      </Popover>
    </>
  )
}
