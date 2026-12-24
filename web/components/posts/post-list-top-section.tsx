'use client'

import type { ReactNode } from 'react'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { FilterBar } from '@/components/shared/filter-bar'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { TitleRouteDropdown } from '@/components/shared/title-route-dropdown'
import { postRouteConfigs, type PostRouteConfig } from '@/lib/route-configs'
import { useTranslations } from '@/lib/i18n/use-translations'

const EMPTY_ROLES: readonly string[] = []

export function PostListTopSection({
  config,
  filters,
  viewToggle,
  isAuthenticated,
  userRoles = EMPTY_ROLES,
}: {
  config: PostRouteConfig
  filters: ReactNode
  viewToggle: ReactNode
  isAuthenticated: boolean
  userRoles?: readonly string[]
}) {
  const t = useTranslations()
  const breadcrumbItems = buildBreadcrumbsForPath(`/${config.pluralPath}`, {
    isAuthenticated,
    userRoles,
    tail: [{ name: t(config.title), path: `/${config.pluralPath}` }],
  })
  const activeLabel =
    config.pluralPath === 'posts'
      ? t('extracted.posts.postListTopSection.all_a52ace42')
      : t(config.title)

  return (
    <div
      className='space-y-4'
      data-pw='post-list-top-section'
    >
      <Breadcrumbs items={breadcrumbItems} />

      {/* Room for the floating aside toggle, which hangs over the column's top right. */}
      <h1 className='min-w-0 max-w-full pr-12 leading-none'>
        <TitleRouteDropdown
          label={activeLabel}
          dataPw='post-type-title-dropdown-trigger'
          items={Object.values(postRouteConfigs).map(routeConfig => ({
            label:
              routeConfig.pluralPath === 'posts'
                ? t('extracted.posts.postListTopSection.all_a52ace42')
                : t(routeConfig.title),
            href: `/${routeConfig.pluralPath}`,
            active: routeConfig.pluralPath === config.pluralPath,
          }))}
        />
      </h1>

      <FilterBar viewToggle={viewToggle}>{filters}</FilterBar>
    </div>
  )
}
