import { TableScrollRegion } from '@/components/ui/table-scroll-region'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface AdminTableShellProps {
  'aria-label': string
  children: ReactNode
  className?: string
  dataPw?: string
  emptyMessage?: string
  isEmpty?: boolean
}

export function AdminTableShell({
  'aria-label': ariaLabel,
  children,
  className,
  dataPw,
  emptyMessage,
  isEmpty = false,
}: AdminTableShellProps) {
  return (
    <div className={cn('overflow-hidden rounded-lg bg-card shadow-sm dark:shadow-none', className)}>
      <TableScrollRegion aria-label={ariaLabel}>{children}</TableScrollRegion>
      {isEmpty && emptyMessage ? (
        <div className='px-4 py-12 text-center'>
          <p
            className='text-muted-foreground'
            data-focus-fallback
            // oxlint-disable-next-line no-mistakes/playwright-literals, no-mistakes/playwright-defaults -- call sites pass a literal; omitted otherwise
            data-pw={dataPw}
            tabIndex={-1}
          >
            {emptyMessage}
          </p>
        </div>
      ) : null}
    </div>
  )
}
