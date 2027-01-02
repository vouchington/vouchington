'use client'

import type { ComponentProps, ReactNode } from 'react'
import Link from 'next/link'
import { entityMenubarTriggerClassName } from '@/components/shared/entity-menubar-classes'
import { cn } from '@/lib/utils'

// A new route mounts its own row at scrollLeft 0. Reveal the current link on
// mount and resize without moving the document or overriding manual scrolling.
function revealActiveTab(link: HTMLAnchorElement | null) {
  const row = link?.parentElement
  if (!link || !row || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(() => {
    const bounds = row.getBoundingClientRect()
    const tab = link.getBoundingClientRect()
    const left = bounds.left + row.clientLeft
    const right = left + row.clientWidth
    if (tab.right > right) row.scrollBy(Math.ceil(tab.right - right), 0)
    else if (tab.left < left) row.scrollBy(Math.floor(tab.left - left), 0)
  })
  observer.observe(row)
  return () => observer.disconnect()
}

/**
 * A few views of one page, visible at once. The row scrolls sideways on narrow screens.
 * Plain links in a `nav`, not a menubar: each one opens another address.
 */
export function LinkTabs({
  label,
  className,
  children,
  'data-pw': dataPw,
}: {
  label: string
  className?: string
  children: ReactNode
  'data-pw'?: string
}) {
  return (
    <nav
      aria-label={label}
      // oxlint-disable-next-line no-mistakes/playwright-literals, no-mistakes/playwright-defaults -- each page passes its own literal id, and a default here would be an id no page uses
      data-pw={dataPw}
      className={cn(
        // From `sm` up the row is as tall as a filter control, `FILTER_CONTROL_HEIGHT`.
        'flex w-full gap-1 overflow-x-auto rounded-md border border-border/80 bg-background p-0.5 shadow-xs scrollbar-hide sm:h-9',
        className,
      )}
    >
      {children}
    </nav>
  )
}

export function LinkTab({
  active,
  'data-pw': dataPw,
  ...props
}: Omit<ComponentProps<typeof Link>, 'className' | 'prefetch' | 'ref'> & {
  active: boolean
  'data-pw': string
}) {
  return (
    <Link
      {...props}
      ref={active ? revealActiveTab : undefined}
      prefetch={false}
      aria-current={active ? 'page' : undefined}
      data-active={active ? 'true' : 'false'}
      // oxlint-disable-next-line no-mistakes/playwright-literals, no-mistakes/playwright-defaults -- each page passes its own literal id, and a default here would be an id no page uses
      data-pw={dataPw}
      className={cn(
        'inline-flex shrink-0 items-center',
        entityMenubarTriggerClassName,
        // Less side padding on phones, so the news row's five tabs fit a 390px screen.
        'px-2.5 sm:px-3',
        // Touch screens need a 44px target. From `sm` up the row sets the height.
        'min-h-11 sm:min-h-0 sm:py-0',
      )}
    />
  )
}
