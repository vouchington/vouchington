'use client'
import { usePathname } from 'next/navigation'
import { EntityMenubarNav } from '@/components/shared/entity-menubar-nav'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { isActivePath, isActiveSegment } from '@/lib/utils/path'
import type { TopicMetrics, TopicTypes } from '@/types/topics'
import {
  formatTabLabel,
  hasCappedPostCounts,
  buildPostTab,
  type TopicDetailTab,
} from './topic-detail-tabs-helpers'
import { buildAdminTabItems } from './topic-admin-tab-items'
import { buildTopicDetailMenubarItems } from './topic-detail-tabs-menubar-items'
type TopicDetailTabsProps = {
  topicType: string
  topicId: string
  topicSlug?: string | null
  metrics?: Partial<TopicMetrics>
  topicTypeName?: TopicTypes
  allowReviews?: boolean
  referralProgramId?: string | null
  isAuthenticated?: boolean
  isAdmin?: boolean
  canViewCrawlHistory?: boolean
}
export function TopicDetailTabs({
  topicType,
  topicId,
  topicSlug,
  metrics,
  topicTypeName,
  allowReviews,
  referralProgramId,
  isAuthenticated,
  isAdmin,
  canViewCrawlHistory,
}: TopicDetailTabsProps) {
  const pathname = usePathname()
  const uiLocale = useUiLocale()
  const t = useTranslations()
  const idOrSlug = topicSlug ?? topicId
  const experiences = buildPostTab(metrics, {
    countKey: 'experiences',
    label: t('extracted.topics.topicDetailTabs.experiences_1da65e3a'),
    name: 'experiences',
    path: `/${topicType}/${idOrSlug}/experiences`,
    isActive: isActiveSegment(pathname, 'experiences'),
    uiLocale,
  })
  const totalPostCount =
    (metrics?.count?.discussions ?? 0) +
    (metrics?.count?.reviews ?? 0) +
    (metrics?.count?.['experiences'] ?? 0)
  const totalViewerCount =
    (metrics?.viewer_count?.discussions ?? 0) +
    (metrics?.viewer_count?.reviews ?? 0) +
    (metrics?.viewer_count?.['experiences'] ?? 0)
  const isOnPostsRoute = isActiveSegment(pathname, 'posts')
  const postsLabel = t('extracted.topics.topicDetailTabs.posts_a80811cf')
  const lowerBound = hasCappedPostCounts(metrics)
  const latestCount = metrics?.count?.latest ?? 0
  const latestLabel = t('extracted.topics.topicDetailTabs.latest_8730d3c2')
  const newsCount = metrics?.count?.news ?? 0
  const newsLabel = t('extracted.topics.topicDetailTabs.news_69752f23')
  const tabs = [
    experiences,
    totalPostCount > 0 || totalViewerCount > 0 || lowerBound || isOnPostsRoute
      ? {
          name: 'posts',
          label:
            totalPostCount > 0 || totalViewerCount > 0 || lowerBound
              ? formatTabLabel(
                  postsLabel,
                  totalPostCount,
                  totalViewerCount > totalPostCount || lowerBound,
                  uiLocale,
                )
              : postsLabel,
          path: `/${topicType}/${idOrSlug}/posts`,
        }
      : undefined,
    allowReviews !== false
      ? buildPostTab(metrics, {
          countKey: 'reviews',
          label: t('extracted.topics.topicDetailTabs.reviews_84cb7871'),
          name: 'reviews',
          path: `/${topicType}/${idOrSlug}/reviews`,
          isActive: isActiveSegment(pathname, 'reviews'),
          uiLocale,
        })
      : undefined,
    topicTypeName === 'referral_program' || referralProgramId != null
      ? {
          name: 'referral-links',
          label: t('extracted.topics.topicDetailTabs.referralLinks_4348d2ad'),
          path: `/${topicType}/${idOrSlug}/referral-links`,
        }
      : undefined,
    latestCount > 0 || isActiveSegment(pathname, 'latest') || topicTypeName === 'rss_feed'
      ? {
          name: 'latest',
          label:
            latestCount > 0
              ? formatTabLabel(latestLabel, latestCount, false, uiLocale)
              : latestLabel,
          path: `/${topicType}/${idOrSlug}/latest`,
        }
      : undefined,
    topicTypeName === 'rss_feed' && canViewCrawlHistory
      ? {
          name: 'crawls',
          label: t('extracted.manageSource.crawlHistorySection.crawlHistory_a878daa5'),
          path: `/${topicType}/${idOrSlug}/crawls`,
        }
      : undefined,
    newsCount > 0 || isActiveSegment(pathname, 'news')
      ? {
          name: 'news',
          label: newsCount > 0 ? formatTabLabel(newsLabel, newsCount, false, uiLocale) : newsLabel,
          path: `/${topicType}/${idOrSlug}/news`,
        }
      : undefined,
    isAuthenticated
      ? {
          name: 'manage-tags',
          label: t('extracted.topics.topicDetailTabs.manageTags_7a3cc33f'),
          path: `/${topicType}/${topicId}/tags/topic`,
        }
      : undefined,
  ].filter((tab): tab is TopicDetailTab => tab !== undefined)
  if (tabs.length === 0 && !isAdmin) return null
  const isOnSettingsPath = isAdmin && isActivePath(pathname, `/${topicType}/${idOrSlug}/settings`)

  const activeTab = isOnSettingsPath
    ? 'settings'
    : (tabs.find(tab => {
        if (tab.name === 'manage-tags') {
          return isActivePath(pathname, `/${topicType}/${topicId}/tags`)
        }
        if (tab.name === 'crawls') {
          return isActivePath(pathname, tab.path)
        }
        return isActiveSegment(pathname, tab.name)
      })?.name ??
      (isActiveSegment(pathname, 'experiences') ? 'experiences' : tabs[0]?.name) ??
      'posts')
  const adminMenubarItems = isAdmin
    ? buildAdminTabItems(topicType, topicId, topicSlug, pathname, topicTypeName)
    : []
  const menubarItems = buildTopicDetailMenubarItems({
    tabs,
    activeTab,
    pathname,
    topicType,
    topicId,
    topicTypeName,
    t,
  })
  return (
    <EntityMenubarNav
      items={[...menubarItems, ...adminMenubarItems]}
      ariaLabel={t('extracted.topics.topicDetailTabs.topicDetailNavigation_2f3cc382')}
      preserveScrollOnNavigation
    />
  )
}
