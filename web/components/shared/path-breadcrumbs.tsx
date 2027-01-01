'use client'

import { usePathname } from 'next/navigation'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { useResolvedBreadcrumbs } from '@/lib/navigation/use-resolved-breadcrumbs'
import type { BreadcrumbNavItem } from '@/lib/seo/structured-data-breadcrumbs'

interface PathBreadcrumbsProps {
  /** The name of the current page, usually its `h1`. */
  title: string
  /** Pages between the section and this page, outermost first. */
  parents?: BreadcrumbNavItem[]
}

const NO_PARENTS: BreadcrumbNavItem[] = []

/** The breadcrumb trail of the page being viewed: its section, any parent pages, then the page. */
export function PathBreadcrumbs({ title, parents = NO_PARENTS }: PathBreadcrumbsProps) {
  const pathname = usePathname()
  const items = useResolvedBreadcrumbs({ tail: [...parents, { name: title, path: pathname }] })
  return <Breadcrumbs items={items} />
}
