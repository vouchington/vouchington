import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'
import type { BreadcrumbNavItem } from '@/lib/seo/structured-data-breadcrumbs'

const COPYRIGHT_CRUMB: BreadcrumbNavItem = {
  nameKey: 'shared.pages.titles.copyright',
  path: '/copyright',
}

/** The trail of a page under `/copyright`. `noticeId` adds the notice that the page acts on. */
export function CopyrightBreadcrumbs({ title, noticeId }: { title: string; noticeId?: string }) {
  const parents: BreadcrumbNavItem[] = noticeId
    ? [
        COPYRIGHT_CRUMB,
        { nameKey: 'shared.pageTitle.copyrightNotice', path: `/copyright/notices/${noticeId}` },
      ]
    : [COPYRIGHT_CRUMB]
  return (
    <PathBreadcrumbs
      title={title}
      parents={parents}
    />
  )
}
