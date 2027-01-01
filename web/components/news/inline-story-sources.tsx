'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ListContinuation } from '@/components/shared/list-continuation'
import { getStoryMemberPage } from '@/lib/api/client/stories'
import { useTranslations } from '@/lib/i18n/use-translations'
import { articleLink } from '@/lib/api/client/reader-click'
import { appendUtm, isExternalHref, OUTBOUND_UTM } from '@/lib/url/utm'
import { RssFeedItemTitle } from '@/components/rss-feed-items/rss-feed-item-title'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import type { RssFeedItem, StoryMemberPage, StoryPageResponse } from '@/types/rss-feed-items'
import onError from '@/lib/on-error'

export function InlineStorySources({
  hiddenItemIds,
  storyId,
  primaryItemId,
  preview,
  initialItems,
  initialBookmarks,
}: {
  hiddenItemIds?: ReadonlySet<string>
  storyId: string | null
  primaryItemId: string
  preview?: StoryMemberPage
  initialItems: Record<string, RssFeedItem>
  initialBookmarks?: Record<string, Record<string, boolean>>
}) {
  const t = useTranslations()
  const [pages, setPages] = useState<StoryPageResponse[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  if (!storyId || !preview) return null

  const items = new Map(Object.entries(initialItems))
  const bookmarks: Record<string, Record<string, boolean>> = { ...initialBookmarks }
  for (const page of pages) Object.assign(bookmarks, page.bookmarks)
  for (const page of pages) {
    for (const [id, item] of Object.entries(page.rss_feed_items)) items.set(id, item)
  }
  const memberIds = [
    ...new Set([...(preview.item_ids ?? []), ...pages.flatMap(page => page.item_ids)]),
  ].filter(id => id !== primaryItemId && !hiddenItemIds?.has(id) && items.has(id))
  const lastPage = pages.at(-1)
  const pageInfo = lastPage?.page_info ?? preview.page_info
  const hasNextPage = pageInfo.has_next_page && pageInfo.end_cursor !== null

  const loadMore = async () => {
    if (loading || !hasNextPage || !pageInfo.end_cursor) return
    setLoading(true)
    setLoadError(false)
    try {
      const page = await getStoryMemberPage(storyId, {
        after: pageInfo.end_cursor,
        excludeItemId: primaryItemId,
      })
      setPages(previous => [...previous, page])
    } catch (err) {
      setLoadError(true)
      onError(err, {
        fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
      })
    } finally {
      setLoading(false)
    }
  }

  if (memberIds.length === 0 && !hasNextPage) return null
  return (
    <details className='rounded-md border px-3 py-2'>
      <summary className='cursor-pointer text-sm font-medium'>
        {t(
          hasNextPage
            ? 'extracted.news.newsItemClusterRelatedItems.relatedArticlesMore'
            : 'extracted.news.newsItemClusterRelatedItems.relatedArticles',
          {
            count: memberIds.length,
          },
        )}
      </summary>
      <ul className='mt-2 space-y-2'>
        {memberIds.map(id => {
          const item = items.get(id)!
          const href = isExternalHref(item.url.url)
            ? appendUtm(item.url.url, OUTBOUND_UTM)
            : item.url.url
          const title = item.data.title ? decodeHtmlEntities(item.data.title) : null
          return (
            <InlineStorySourceLink
              key={id}
              id={id}
              item={item}
              href={href}
              title={title}
              initialRead={bookmarks[id]?.read === true}
              fallback={t('shared.sourceKind.untitled')}
            />
          )
        })}
      </ul>
      <ListContinuation isShown={hasNextPage}>
        <div className='mt-2'>
          {loadError && (
            <p role='alert'>{t('extracted.news.newsItemClusterRelatedItems.loadError')}</p>
          )}
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={loading}
            onClick={loadMore}
          >
            {loading
              ? t('extracted.news.newsItemClusterRelatedItems.loading')
              : loadError
                ? t('extracted.news.newsItemClusterRelatedItems.retry')
                : t('extracted.news.newsItemClusterRelatedItems.loadMore')}
          </Button>
        </div>
      </ListContinuation>
    </details>
  )
}

function InlineStorySourceLink({
  id,
  item,
  href,
  title,
  initialRead,
  fallback,
}: {
  id: string
  item: RssFeedItem
  href: string
  title: string | null
  initialRead: boolean
  fallback: string
}) {
  const { setRead } = useReadBookmark('rss_feed_item', id, initialRead)
  return (
    <li>
      <Link
        href={href}
        {...articleLink(id)}
        onClick={() => setRead(true)}
        target='_blank'
        rel='nofollow noopener noreferrer'
        className='hover:underline'
      >
        <RssFeedItemTitle
          title={title}
          detectedLanguage={item.lingua_rs_detected_language}
          fallback={fallback}
        />
      </Link>
    </li>
  )
}
