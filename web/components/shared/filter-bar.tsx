import type { ReactNode } from 'react'

/**
 * A list's filters with its view toggle beside them. The server HTML can be painted before the toggle
 * arrives, so the row itself, which is parsed first, holds the toggle's column: the filters are the
 * same width with or without it. The toggle fills that column, so this is the only place its width is
 * set. Without a toggle there is no column. `--filter-toggle-space` is that column plus the gap, so a
 * row below the first one can widen under the toggle.
 */
export function FilterBar({
  children,
  viewToggle,
}: {
  children: ReactNode
  viewToggle: ReactNode
}) {
  if (!viewToggle) return <div className='flex flex-wrap items-center gap-2'>{children}</div>
  return (
    <div className='grid grid-cols-[minmax(0,1fr)_4rem] items-start gap-2 [--filter-toggle-space:4.5rem]'>
      {/* Top-aligned: a child can be two rows tall, and a control beside it stays on the first. */}
      <div className='flex flex-wrap items-start gap-2'>{children}</div>
      <div className='[&>button]:w-full'>{viewToggle}</div>
    </div>
  )
}
