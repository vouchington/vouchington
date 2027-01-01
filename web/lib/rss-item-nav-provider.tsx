'use client'

import { useMemo } from 'react'
import { useArticleBookmarkChanges } from '@/components/shared/use-article-bookmark-changes'
import { RssItemNavContext, type RssItemNavContextValue } from './rss-item-nav-context'

const noopLoadMore = () => {}

export function RssItemNavProvider({
  children,
  orderedItemIds,
  hasNextPage = false,
  endCursor = null,
  resetKey,
  loadingMore = false,
  onLoadMore = noopLoadMore,
  getArticle: getListedArticle,
}: {
  children: React.ReactNode
  orderedItemIds: string[]
  hasNextPage?: boolean
  endCursor?: string | null
  resetKey?: symbol
  loadingMore?: boolean
  onLoadMore?: () => void | Promise<void | boolean>
  getArticle?: RssItemNavContextValue['getArticle']
}) {
  const bookmarkChanges = useArticleBookmarkChanges()
  const value = useMemo(() => {
    // The list still holds the bookmarks it loaded with, so apply what the reader changed since.
    const getArticle =
      getListedArticle &&
      ((id: string) => {
        const article = getListedArticle(id)
        const changed = bookmarkChanges[id]
        if (!article || !changed) return article
        return { ...article, bookmarks: { [id]: { ...article.bookmarks?.[id], ...changed } } }
      })
    return {
      orderedItemIds,
      hasNextPage,
      endCursor,
      resetKey,
      loadingMore,
      loadMore: onLoadMore,
      getArticle,
    }
  }, [
    orderedItemIds,
    hasNextPage,
    endCursor,
    resetKey,
    loadingMore,
    onLoadMore,
    getListedArticle,
    bookmarkChanges,
  ])
  return <RssItemNavContext.Provider value={value}>{children}</RssItemNavContext.Provider>
}
