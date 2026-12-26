import { headers } from 'next/headers'
import { Suspense, type ComponentProps } from 'react'
import * as Sentry from '@sentry/nextjs'
import { CommunityNavSkeleton } from '@/components/communities/community-nav-skeleton'
import { NewsHistoryProvider, NewsHistorySlot } from '@/components/news/news-history-slot'
export const dynamic = 'force-dynamic'

import { notFound, redirect } from 'next/navigation'
import { getCommunityDetail, getCommunityListItemCounts } from '@/lib/api/server'
import { CommunityAside } from './community-aside'
import { loadStreamingRoster } from './load-community-role-members'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import { CommunityHeader } from '@/components/communities/community-header'
import { CommunityNav } from '@/components/communities/community-nav'
import { PageWithAside } from '@/components/page-with-aside'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { communityHref } from '@/lib/links/entity-href'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'

interface LayoutProps {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}

// Other children still have their own redirect or access checks.
const listRoutes = new Set([
  '',
  '/members',
  '/news',
  '/news/topics',
  '/news/sources',
  '/lists/topics',
  '/lists/feeds',
  '/lists/posts',
  '/lists/domains',
  '/lists/urls',
])

async function CommunityTabs({
  news,
  nav,
}: {
  news: Promise<boolean | null>
  nav: Omit<ComponentProps<typeof CommunityNav>, 'newsEnabled'>
}) {
  const enabled = await news
  if (enabled !== null)
    return (
      <CommunityNav
        {...nav}
        newsEnabled={enabled}
      />
    )
  const t = await getTranslations()
  return (
    <>
      <CommunityNav
        {...nav}
        newsEnabled={false}
      />
      <p
        role='alert'
        className='text-sm text-destructive'
      >
        {t('extracted.app.error.somethingWentWrong_ab827e3f')}
      </p>
    </>
  )
}

export default async function CommunityLayout({ params, children }: LayoutProps) {
  const { slug } = await params
  const [communityData, uiLocale, currentUser, requestHeaders] = await Promise.all([
    getCommunityDetail(slug),
    getResolvedUiLocale(),
    getCurrentUser(),
    headers(),
  ])

  if (!communityData || 'application' in communityData) {
    if (isModerationStaff(currentUser)) {
      return <PageWithAside>{children}</PageWithAside>
    }
    if (communityData) redirect(`${communityHref({ slug })}/apply`)
    notFound()
  }

  const { community, community_metrics, membership } = communityData
  const hasPendingApplication = communityData.has_pending_application ?? false
  const currentUserRole = membership?.removed_at == null ? membership?.role : null
  const nav = {
    slug: community.slug,
    visibility: community.visibility,
    membership,
    currentUserRole,
    hasPendingApplication,
  }
  const news =
    hasPendingApplication && currentUser
      ? Promise.resolve(false)
      : returnNullForMissingEntity(getCommunityListItemCounts(slug), {
          nullStatusCodes: [403, 404],
        }).then(counts => !!counts && counts.topic + counts.rss_feed > 0)
  const base = communityHref(community)
  const path = requestHeaders.get('x-pathname')
  const stream =
    currentUser &&
    !hasPendingApplication &&
    path?.startsWith(base) &&
    listRoutes.has(path.slice(base.length))
  const navigation = stream ? (
    <Suspense fallback={<CommunityNavSkeleton />}>
      <CommunityTabs
        nav={nav}
        news={news.catch((err: unknown) => {
          Sentry.captureException(err, { tags: { context: 'community-news-tab' } })
          return null
        })}
      />
    </Suspense>
  ) : (
    <CommunityNav
      {...nav}
      newsEnabled={await news}
    />
  )
  const breadcrumbItems = buildBreadcrumbsForPath(communityHref(community), {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [
      { nameKey: 'extracted.intents.productSocial.communities_c864f329', path: '/communities' },
      { name: community.name, path: communityHref(community) },
    ],
  })

  const asideContent = (
    <CommunityAside
      community={community}
      community_metrics={community_metrics}
      slug={slug}
      hasPendingApplication={hasPendingApplication}
      roster={stream ? loadStreamingRoster(slug) : undefined}
      uiLocale={uiLocale}
    />
  )

  return (
    <NewsHistoryProvider>
      <PageWithAside
        aside={
          <>
            <NewsHistorySlot />
            {stream ? <Suspense fallback={null}>{asideContent}</Suspense> : asideContent}
          </>
        }
      >
        <div className='space-y-4'>
          <Breadcrumbs items={breadcrumbItems} />
          <CommunityHeader
            community={community}
            metrics={community_metrics ?? undefined}
            membership={membership}
            hasPendingApplication={hasPendingApplication}
            hasActiveBan={communityData.has_active_ban}
          />
          {navigation}
          {children}
        </div>
      </PageWithAside>
    </NewsHistoryProvider>
  )
}
