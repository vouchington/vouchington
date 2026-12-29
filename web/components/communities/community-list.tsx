'use client'

import { getPaginatedQueryKey } from '@vouchington/api-client/paginated-list'
import { useReaderImpressions, type ReadingList } from '@/lib/api/client/reader-impression'

/**
 * Community list component with infinite scroll
 * Displays a grid of community cards, accumulating pages client-side
 */

import { useRef, useState } from 'react'
import { CommunityCard } from './community-card'
import { getPaginatedPage } from '@/lib/api/client'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { CommunitiesSearchResponseBody } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'

interface CommunityListProps {
  impressions?: ReadingList
  data: CommunitiesSearchResponseBody
  /** API endpoint for fetching subsequent pages, e.g. '/api/v1/communities' */
  nextPageEndpoint?: string
  /** Initial query, including any starting `after` cursor. Later pages override that cursor. */
  nextPageParams?: PaginatedListParams
}
const EMPTY_PAGE_PARAMS: PaginatedListParams = {}

export function CommunityList({
  impressions,
  data,
  nextPageEndpoint = '',
  nextPageParams = EMPTY_PAGE_PARAMS,
}: CommunityListProps) {
  const t = useTranslations()
  const {
    pages,
    hasNextPage,
    endCursor,
    loadMore,
    loadingMore,
    fetchError,
    clearError,
    resetKey,
    refreshLoadedPages,
  } = usePaginatedList(data, nextPageEndpoint, nextPageParams)

  const [pendingRefresh, setPendingRefresh] = useState<{ key: symbol }>()
  const retryRefreshKey = useRef<symbol | null>(null)
  // A route refresh updates only the server page. Replay the cursor chain for later cards.
  async function refreshDirectory() {
    // Remember which query to replay if a later page fails.
    retryRefreshKey.current = resetKey
    const request = { key: resetKey }
    setPendingRefresh(request)
    await refreshLoadedPages(() =>
      getPaginatedPage<CommunitiesSearchResponseBody>(nextPageEndpoint, nextPageParams),
    )
    setPendingRefresh(current => (current === request ? undefined : current))
  }

  async function continueDirectory() {
    if (fetchError && retryRefreshKey.current === resetKey) {
      await refreshDirectory()
      // Retrying a failed refresh did not consume the next cursor.
      return false
    }
    retryRefreshKey.current = null
    return loadMore()
  }

  const allResults = mergePageResultsById(pages)
  const allCommunities = mergeRecords(pages, page => page.communities)
  const visibleCommunities = allResults.flatMap(result => {
    const community = allCommunities[result.id]
    return community ? [community] : []
  })
  const allMetrics = mergeRecords(pages, page => page.community_metrics ?? {})
  const allMemberships = mergeRecords(pages, page => page.community_memberships ?? {})
  const bannedIds = new Set(pages.flatMap(page => page.active_ban_community_ids ?? []))
  const allPendingIds = new Set(pages.flatMap(page => page.pending_application_community_ids ?? []))

  const observeList = useReaderImpressions(
    impressions,
    'community',
    getPaginatedQueryKey(nextPageEndpoint, nextPageParams),
    visibleCommunities.map(community => community.id),
  )
  const canLoadMore = hasNextPage && !!nextPageEndpoint

  return (
    <InfiniteScroll
      hasNextPage={canLoadMore}
      endCursor={endCursor}
      onLoadMore={continueDirectory}
      loadingMore={loadingMore || pendingRefresh?.key === resetKey}
      fetchError={fetchError}
      clearError={clearError}
      // A reload can discard an in-flight next page without changing its cursor.
      resetKey={pages[0]}
      itemCount={visibleCommunities.length}
      emptyState={
        <EmptyState
          icon='search'
          title={t('extracted.communities.communityList.noCommunitiesFound_1875e081')}
          description={t(
            'extracted.communities.communityList.checkBackLaterOrTryAdjusting_e1730dbd',
          )}
        />
      }
    >
      <div
        ref={observeList}
        className='space-y-3'
      >
        {visibleCommunities.map(community => (
          <CommunityCard
            key={community.id}
            refreshDirectory={pages[0]?.communities[community.id] ? undefined : refreshDirectory}
            community={community}
            metrics={allMetrics[community.id]}
            membership={allMemberships[community.id]}
            hasPendingApplication={allPendingIds.has(community.id)}
            hasActiveBan={bannedIds.has(community.id)}
          />
        ))}
      </div>
    </InfiniteScroll>
  )
}
