import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type TableScrollRegionProps = {
  children: ReactNode
  className?: string
  'data-pw'?: string
} & ({ 'aria-label': string } | { 'aria-labelledby': string })

export function TableScrollRegion({ children, className, ...props }: TableScrollRegionProps) {
  return (
    <section
      {...props}
      className={cn(
        'overflow-x-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
        className,
      )}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The scroll container needs keyboard focus for arrow-key scrolling.
      tabIndex={0}
    >
      {children}
    </section>
  )
}
