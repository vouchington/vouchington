import { TableScrollRegion } from '@/components/ui/table-scroll-region'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface AdminTableShellProps {
  'aria-label': string
  children: ReactNode
  className?: string
  emptyMessage?: string
  isEmpty?: boolean
}

export function AdminTableShell({
  'aria-label': ariaLabel,
  children,
  className,
  emptyMessage,
  isEmpty = false,
}: AdminTableShellProps) {
  return (
    <div className={cn('overflow-hidden rounded-lg bg-card shadow-sm dark:shadow-none', className)}>
      <TableScrollRegion aria-label={ariaLabel}>{children}</TableScrollRegion>
      {isEmpty && emptyMessage ? (
        <div className='p-12 text-center'>
          <p
            className='text-muted-foreground'
            data-focus-fallback
            tabIndex={-1}
          >
            {emptyMessage}
          </p>
        </div>
      ) : null}
    </div>
  )
}
