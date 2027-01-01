import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/**
 * Single source of truth for the 1440px max-width content column. The root layout wraps every
 * page in it, and the navbar and aside toggle use it too, so their edges line up.
 *
 * The outer element (nav, main) owns the px-4 gutter; this component only applies centering
 * and the max-width cap. At 1440px the gutter stays equal to the 16px aside gap on windows up
 * to 1728px wide with the sidebar open.
 */
export function ContentContainer({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-pw='content-container'
      className={cn('mx-auto w-full max-w-[1440px]', className)}
      {...props}
    />
  )
}
