/* oxlint-disable no-mistakes/playwright-literals -- Breadcrumb IDs interpolate the caller path slug. The slug function stays outside data-pw because ast-grep bans inline calls there. */
'use client'

import * as React from 'react'
import Link from 'next/link'
import { Slot } from '@radix-ui/react-slot'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  resolveBreadcrumbName,
  type BreadcrumbNavItem,
} from '@/lib/seo/structured-data-breadcrumbs'
import { useTranslations } from '@/lib/i18n/use-translations'

const rowHeight = { link: 'min-h-7', current: 'min-h-5' }

function Breadcrumb({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<'nav'> & {
  separator?: React.ReactNode
  ref?: React.Ref<HTMLElement>
}) {
  const t = useTranslations()

  return (
    <nav
      ref={ref}
      aria-label={t('extracted.ui.breadcrumb.breadcrumb_d6dc6b5e')}
      data-pw='breadcrumb-nav'
      // The floating page sidebar button hangs over the top right corner of the content.
      className={cn('min-w-0 max-w-full pr-12', className)}
      {...props}
    />
  )
}

function BreadcrumbList({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<'ol'> & { ref?: React.Ref<HTMLOListElement> }) {
  return (
    <ol
      ref={ref}
      className={cn(
        'flex flex-wrap items-center gap-1.5 min-w-0 max-w-full text-sm text-muted-foreground sm:gap-2.5',
        className,
      )}
      {...props}
    />
  )
}

function BreadcrumbItem({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<'li'> & { ref?: React.Ref<HTMLLIElement> }) {
  return (
    <li
      ref={ref}
      className={cn('inline-flex max-w-full min-w-0 items-center gap-1.5', className)}
      {...props}
    />
  )
}

function BreadcrumbLink({
  asChild,
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<'a'> & {
  asChild?: boolean
  ref?: React.Ref<HTMLAnchorElement>
}) {
  const Comp = asChild ? Slot : 'a'

  return (
    <Comp
      ref={ref}
      className={cn(
        'inline-flex max-w-full min-w-0 items-center [overflow-wrap:anywhere] transition-colors hover:text-foreground',
        rowHeight.link,
        className,
      )}
      {...props}
    />
  )
}

function BreadcrumbPage({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<'span'> & { ref?: React.Ref<HTMLSpanElement> }) {
  return (
    <span
      ref={ref}
      aria-current='page'
      className={cn('block max-w-full min-w-0 truncate font-normal text-foreground', className)}
      {...props}
    />
  )
}

const BreadcrumbSeparator = ({ children, className, ...props }: React.ComponentProps<'li'>) => (
  <li
    role='presentation'
    aria-hidden='true'
    className={cn('shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5', className)}
    {...props}
  >
    {children ?? <ChevronRight />}
  </li>
)

interface BreadcrumbsProps {
  items: BreadcrumbNavItem[]
}

function breadcrumbPathSlug(path: string): string {
  const slug = path
    .replace(/^\/+|(?<!\/)\/+$/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|(?<!-)-+$/g, '')
    .toLowerCase()
  return slug || 'home'
}

function Breadcrumbs({ items }: BreadcrumbsProps) {
  const t = useTranslations()

  if (items.length === 0) return null

  // Until the list arrives, an empty nav lets its parent's space-y margin collapse
  // through the page. Reserve one row (a link is taller than the current label).
  return (
    <Breadcrumb className={items.length > 1 ? rowHeight.link : rowHeight.current}>
      <BreadcrumbList>
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          const pathSlug = breadcrumbPathSlug(item.path)
          const name = resolveBreadcrumbName(item, t)

          return (
            <React.Fragment key={`${name}:${item.path}`}>
              <BreadcrumbItem>
                {isLast ? (
                  <BreadcrumbPage data-pw={`breadcrumb-current-${pathSlug}`}>{name}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link
                      href={item.path}
                      data-pw={`breadcrumb-link-${pathSlug}`}
                      prefetch={false}
                    >
                      {name}
                    </Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator />}
            </React.Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export { Breadcrumbs }
