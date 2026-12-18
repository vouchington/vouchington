'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getStoryMemberPage } from '@/lib/api/client/stories'
import {
  updateStory,
  type FirstStorySelection,
  type StoryState,
} from './news-item-cluster-projection'

export function useNewsItemStoryContinuations({
  selections,
  key,
  viewerId,
}: {
  selections: Map<string, FirstStorySelection>
  key: symbol
  viewerId: string | null
}) {
  const requestScope = useMemo(
    () => ({
      key,
      viewerId,
      active: new Set<string>(),
    }),
    [key, viewerId],
  )
  const requestScopeRef = useRef(requestScope)
  useLayoutEffect(() => {
    requestScopeRef.current = requestScope
  }, [requestScope])
  const [storyState, setStoryState] = useState<StoryState>({ key, viewerId, byStory: {} })
  const currentStoryState =
    storyState.key === key && storyState.viewerId === viewerId
      ? storyState
      : { key, viewerId, byStory: {} }
  if (currentStoryState !== storyState) setStoryState(currentStoryState)
  const latestSelections = useRef(selections)
  useLayoutEffect(() => {
    latestSelections.current = selections
  }, [selections])

  function patchStory(
    storyId: string,
    selection: FirstStorySelection,
    scope: typeof requestScope,
    patch: Parameters<typeof updateStory>[4],
  ) {
    setStoryState(previous => updateStory(previous, scope, storyId, selection.primaryId, patch))
  }

  function markFailed(storyId: string, selection: FirstStorySelection, scope: typeof requestScope) {
    if (requestScopeRef.current !== scope) return
    patchStory(storyId, selection, scope, { loading: false, error: true })
  }

  async function loadStoryMore(storyId: string) {
    const selection = selections.get(storyId)
    if (!selection) return
    const state = currentStoryState.byStory[storyId]
    if (state && state.primaryId !== selection.primaryId) return
    if (requestScope.active.has(storyId)) return
    requestScope.active.add(storyId)
    const pageInfo = state?.pages.at(-1)?.page_info ?? selection.preview.page_info
    if (!pageInfo.has_next_page || !pageInfo.end_cursor) {
      requestScope.active.delete(storyId)
      return
    }
    patchStory(storyId, selection, requestScope, { loading: true, error: false })
    try {
      const response = await getStoryMemberPage(storyId, {
        after: pageInfo.end_cursor,
        excludeItemId: selection.primaryId,
      })
      if (
        requestScopeRef.current !== requestScope ||
        latestSelections.current.get(storyId)?.primaryId !== selection.primaryId
      )
        return
      setStoryState(previous => {
        if (previous.key !== requestScope.key || previous.viewerId !== requestScope.viewerId)
          return previous
        const prior = previous.byStory[storyId]
        if (prior && prior.primaryId !== selection.primaryId) return previous
        return updateStory(previous, requestScope, storyId, selection.primaryId, {
          pages: [...(prior?.pages ?? []), response],
          loading: false,
          error: false,
        })
      })
    } catch {
      markFailed(storyId, selection, requestScope)
    } finally {
      requestScope.active.delete(storyId)
    }
  }

  return { byStory: currentStoryState.byStory, loadMore: loadStoryMore }
}
