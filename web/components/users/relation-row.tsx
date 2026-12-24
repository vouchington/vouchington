import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A row of a `RelationPages` list. When the row next to it is removed, the focus goes to the row and
 * not to one of its buttons: one more Enter would remove a row nobody chose.
 */
export function RelationRow({
  id,
  className,
  children,
}: {
  id: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      data-pw='relation-row'
      data-focus-row={id}
      data-focus-return
      tabIndex={-1}
    >
      {children}
    </div>
  )
}
