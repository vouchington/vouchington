import type { MessageKey } from '@ts-shared/ui-messages'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { notFound } from 'next/navigation'
import { LinkSelectDropdown } from '@/components/shared/link-select-dropdown'
import { NewsItemClusterList } from '@/components/news/news-item-cluster-list'
import { EmptyState } from '@/components/shared/empty-state'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { NewsFilters } from '@/components/news/news-filters'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getCommunity, getCommunityNews } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createCommunityPathname } from '@/lib/links/entity-href'
import type { NewsFeedType } from '@/lib/feed-route-configs'
import { FeedViewToggle } from '@/components/feed/feed-view-toggle'
import { FilterBar } from '@/components/shared/filter-bar'
import { isInlineNewsReading } from '@/lib/preferences/news-reading-view'
import { readerPageSize } from '@/lib/reader-page-size'

interface CommunityNewsFilter {
  feedType: Extract<NewsFeedType, 'any' | 'follow_rss_feeds' | 'follow_topics'>
  label: MessageKey
  segment?: string
}

interface CommunityNewsPageProps {
  filter: CommunityNewsFilter
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const COMMUNITY_NEWS_FILTERS: CommunityNewsFilter[] = [
  { feedType: 'any', label: 'extracted.components.commandSearchData.all_a52ace42' },
  {
    feedType: 'follow_rss_feeds',
    label: 'extracted.communities.communityNav.sources_caf85b08',
    segment: 'sources',
  },
  {
    feedType: 'follow_topics',
    label: 'extracted.commandSearch.resultGroups.topics_e22820fc',
    segment: 'topics',
  },
]

export async function CommunityNewsPage({ filter, params, searchParams }: CommunityNewsPageProps) {
  const { slug } = await params
  const resolvedSearchParams = await searchParams
  const inline = isInlineNewsReading(resolvedSearchParams)
  const q = typeof resolvedSearchParams.q === 'string' ? resolvedSearchParams.q : undefined
  const [t, communityData] = await Promise.all([getTranslations(), getCommunity(slug)])

  if (!communityData || communityData.has_pending_application) {
    notFound()
  }

  const nextPageParams = {
    limit: readerPageSize(inline),
    feed_type: filter.feedType,
    ...(inline ? { include_content: true } : {}),
    ...(resolvedSearchParams.unread === '1' ? { read: false } : {}),
    ...(q ? { q } : {}),
  }
  const viewer = getCurrentUser()
  const request = getCommunityNews(slug, { searchParams: nextPageParams }).catch((err: unknown) => {
    const message = getListSearchErrorMessage(err)
    if (!message) throw err
    return { error: message }
  })
  observeSectionRequest(request, 'community-news', viewer)
  const currentUser = await viewer

  const { community } = communityData
  const basePath = createCommunityPathname(community, '/news')
  const pathname = filter.segment ? `${basePath}/${filter.segment}` : basePath
  const canDiscussInCommunity = Boolean(
    currentUser &&
    !community.archived_at &&
    ((community.visibility === 'public' && currentUser.roles.includes('administrator')) ||
      (communityData.membership && !communityData.membership.removed_at)),
  )
  const communityDiscussionTarget = canDiscussInCommunity
    ? {
        id: community.id,
        name: community.name,
        slug: community.slug,
        visibility: community.visibility,
        post_approval_required_at: community.post_approval_required_at ?? null,
      }
    : undefined

  const modal = (
    <RssFeedItemModal
      pathname={pathname}
      searchParams={resolvedSearchParams}
      communityDiscussionTarget={communityDiscussionTarget}
    />
  )
  return (
    <div className='space-y-4'>
      <RecentlyViewedAside />
      <FilterBar viewToggle={<FeedViewToggle inline={inline} />}>
        <LinkSelectDropdown
          label={t(filter.label)}
          ariaLabel={t('shared.navigation.communityNewsFilter')}
          items={COMMUNITY_NEWS_FILTERS.map(item => {
            const href = item.segment ? `${basePath}/${item.segment}` : basePath
            const finalHref = q ? `${href}?q=${encodeURIComponent(q)}` : href
            return {
              label: t(item.label),
              href: finalHref,
              active: item.feedType === filter.feedType,
            }
          })}
        />
        <NewsFilters searchKind='news' />
      </FilterBar>
      {await renderStreamedSection(!!currentUser, request, t, newsData =>
        isListSearchErrorResult(newsData) ? (
          <>
            <ListSearchError
              t={t}
              message={newsData.error}
            />
            {modal}
          </>
        ) : (
          <NewsItemClusterList
            impressions={
              community.visibility === 'public'
                ? { list_kind: 'community_news', list_id: community.id }
                : undefined
            }
            data={projectMediaListing(newsData, inline)}
            inline={inline}
            nextPageEndpoint={`/api/v1/communities/${encodeURIComponent(community.slug)}/news`}
            nextPageParams={nextPageParams}
            emptyState={
              <EmptyState
                icon='inbox'
                title={t('shared.communityNews.empty')}
                description={t('shared.communityNews.emptyHint')}
              />
            }
            communityDiscussionTarget={communityDiscussionTarget}
          >
            {modal}
          </NewsItemClusterList>
        ),
      )}
    </div>
  )
}

export const COMMUNITY_NEWS_ALL_FILTER = COMMUNITY_NEWS_FILTERS[0]!
export const COMMUNITY_NEWS_SOURCES_FILTER = COMMUNITY_NEWS_FILTERS[1]!
export const COMMUNITY_NEWS_TOPICS_FILTER = COMMUNITY_NEWS_FILTERS[2]!
