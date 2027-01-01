'use client'

import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { FILTER_CONTROL_HEIGHT } from './filter-control-height'

/**
 * An on/off list filter, boxed like the search field and selects beside it. The whole box toggles it.
 *
 * The browser can paint before the HTML for the checkbox or its label has arrived, and a box that
 * grows then wraps to the next line. An invisible copy of the label, taken from the box's opening tag
 * and indented by the checkbox and gap, gives the box its full size from the start.
 */
export function FilterCheckbox({
  label,
  checked,
  onCheckedChange,
  'data-pw': dataPw = 'filter-checkbox',
}: {
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  'data-pw'?: string
}) {
  const id = useId()
  return (
    <div
      className={cn(
        'relative grid w-fit items-center whitespace-nowrap rounded-md border border-input px-3 text-sm shadow-sm transition-colors before:invisible before:col-start-1 before:row-start-1 before:pl-6 before:content-[attr(data-label)] hover:bg-accent has-[[data-state=checked]]:bg-accent',
        FILTER_CONTROL_HEIGHT,
      )}
      data-label={label}
    >
      <div className='col-start-1 row-start-1 flex items-center gap-2'>
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={next => onCheckedChange(next === true)}
          data-pw={dataPw}
          className='relative z-10'
        />
        <Label
          htmlFor={id}
          // Half-parsed text starts on the first line instead of being centred and then moving up.
          className='cursor-pointer self-start text-sm font-normal after:absolute after:inset-0'
        >
          {label}
        </Label>
      </div>
    </div>
  )
}
