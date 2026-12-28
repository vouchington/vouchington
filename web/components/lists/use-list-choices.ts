'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import type { AddToListItemType } from './add-to-list-dialog'
import { getListsContaining, searchMyLists } from '@/lib/api/client/lists'
import { useTranslations } from '@/lib/i18n/use-translations'
import { toastError } from '@/lib/on-error'
import type { List, ListsSearchResponseBody } from '@/types/api-responses'

const PAGE_SIZE = 100

function listsOf(page: ListsSearchResponseBody): List[] {
  return page.results.map(({ id }) => page.lists[id]).filter((l): l is List => l !== undefined)
}

function nextCursorOf({ page_info: pageInfo }: ListsSearchResponseBody): string | null {
  return pageInfo.has_next_page ? pageInfo.end_cursor : null
}

/** The member's lists, newest first and a page at a time, and which of them hold the item. */
export function useListChoices(itemType: AddToListItemType, entityId: string) {
  const t = useTranslations()
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())
  const [lists, setLists] = useState<Pick<List, 'id' | 'name'>[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  function reportLoadError(err: unknown) {
    toastError(err, t('extracted.lists.addToListMenuItem.failedToLoadLists_674ce92a'))
  }
  const reportFirstLoadError = useEffectEvent(reportLoadError)

  useEffect(() => {
    let active = true
    Promise.all([getListsContaining(itemType, entityId), searchMyLists(PAGE_SIZE)])
      .then(([containing, myLists]) => {
        if (!active) return
        setCheckedIds(new Set(containing.list_ids))
        setLists(listsOf(myLists))
        setNextCursor(nextCursorOf(myLists))
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadFailed(true)
        reportFirstLoadError(err)
      })
    return () => {
      active = false
    }
  }, [itemType, entityId, loadAttempt])

  async function loadMore(after: string) {
    setLoadingMore(true)
    try {
      const page = await searchMyLists(PAGE_SIZE, { after })
      setLists(prev => [...(prev ?? []), ...listsOf(page)])
      setNextCursor(nextCursorOf(page))
    } catch (err) {
      reportLoadError(err)
    } finally {
      setLoadingMore(false)
    }
  }

  function retry() {
    setLoadFailed(false)
    setLoadAttempt(prev => prev + 1)
  }

  return {
    checkedIds,
    setCheckedIds,
    lists,
    setLists,
    nextCursor,
    loadMore,
    loadingMore,
    loadFailed,
    retry,
  }
}
