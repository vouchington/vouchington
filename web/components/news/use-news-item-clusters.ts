'use client'

import { useState } from 'react'
import type { PaginatedPageFetcher } from '@vouchington/api-client/paginated-list'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { mergeRecords } from '@ts-shared/utils/collections'
import { useAuth } from '@/lib/auth/context'
import { useHiddenNewsItems } from './use-hidden-news-items'
import {
  buildClusters,
  orderedVisibleItemIds,
  selectFirstStoryPages,
  type FirstStorySelectionState,
} from './news-item-cluster-projection'
import { mergeClusterPages } from './news-item-cluster-sidecars'
import { retainFirstStorySelections } from './news-item-cluster-selection-state'
import type { MediaListing } from '@/lib/view-models/media-listing'
import { useNewsItemStoryContinuations } from './use-news-item-story-continuations'

export type NewsItemClusterData = ReturnType<typeof useNewsItemClusters>['visibleClusters'][number]

export function useNewsItemClusters<T extends MediaListing>(
  data: T,
  nextPageEndpoint: string,
  nextPageParams: PaginatedListParams,
  fetchPage?: PaginatedPageFetcher<T>,
  keepHiddenItems = false,
) {
  const pagination = usePaginatedList(data, nextPageEndpoint, nextPageParams, { fetchPage })
  const { pages } = pagination
  const viewerId = useAuth().currentUser?.id ?? null
  const hiddenItemIds = useHiddenNewsItems(keepHiddenItems)

  const allFeedItems = mergeRecords(pages, page => page.rss_feed_items)
  const candidates = selectFirstStoryPages(pages, allFeedItems)
  const [firstSelections, setFirstSelections] = useState<FirstStorySelectionState>({
    key: pagination.resetKey,
    viewerId,
    byStory: new Map(),
  })
  const retainedSelections = retainFirstStorySelections(
    firstSelections,
    { key: pagination.resetKey, viewerId },
    candidates,
  )
  if (retainedSelections !== firstSelections) setFirstSelections(retainedSelections)
  const selections = retainedSelections.byStory
  const feedPages = [...new Set([...selections.values()].map(s => s.sourcePage).concat(pages))]
  const storyContinuations = useNewsItemStoryContinuations({
    selections,
    key: pagination.resetKey,
    viewerId,
  })
  const continuationPages = Object.entries(storyContinuations.byStory).flatMap(
    ([storyId, state]) =>
      selections.get(storyId)?.primaryId === state.primaryId ? state.pages : [],
  )
  const { allResults, allItems, ...sidecars } = mergeClusterPages(
    pages,
    feedPages,
    continuationPages,
  )
  const clusters = buildClusters(allResults, allItems, selections, storyContinuations.byStory)
  const unreadOnly = nextPageParams.read === false
  const visibleClusters = clusters.flatMap(cluster => {
    if (hiddenItemIds.has(cluster.primary.id)) return []
    return [
      {
        ...cluster,
        hasMoreStoryItems: cluster.hasMoreStoryItems || cluster.storyLoadError,
        storyItems: cluster.storyItems.filter(
          item =>
            !hiddenItemIds.has(item.id) && (!unreadOnly || !sidecars.allBookmarks[item.id]?.read),
        ),
      },
    ]
  })
  const [expansion, setExpansion] = useState({
    key: pagination.resetKey,
    viewerId,
    ids: new Set<string>(),
  })
  const currentExpansion =
    expansion.key === pagination.resetKey && expansion.viewerId === viewerId
      ? expansion
      : { key: pagination.resetKey, viewerId, ids: new Set<string>() }
  if (currentExpansion !== expansion) setExpansion(currentExpansion)
  const orderedItemIds = orderedVisibleItemIds(visibleClusters, currentExpansion.ids)

  function setExpandedStoryIds(action: React.SetStateAction<Set<string>>) {
    setExpansion(previous => {
      if (previous.key !== pagination.resetKey || previous.viewerId !== viewerId) return previous
      const ids = typeof action === 'function' ? action(previous.ids) : action
      return { ...previous, ids }
    })
  }

  return {
    ...pagination,
    ...sidecars,
    allItems,
    expandedStoryIds: currentExpansion.ids,
    handleExpandedStoryIdsChange: setExpandedStoryIds,
    handleLoadMore: pagination.loadMore,
    handleLoadStoryMore: storyContinuations.loadMore,
    orderedItemIds,
    visibleClusters,
  }
}
