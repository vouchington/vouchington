'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { getStoryMemberPage } from '@/lib/api/client/stories'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import type { NewsItemClusterData } from './use-news-item-clusters'

/**
 * Feed pages carry the full text of their own results only, not of the other articles in a story.
 * Loads that text from the story when its related articles are opened.
 */
export function useInlineStoryBodies(
  clusters: NewsItemClusterData[],
  expandedStoryIds: ReadonlySet<string>,
  contentHtml: Record<string, string>,
) {
  const t = useTranslations()
  const requested = useRef(new Set<string>())
  const [loaded, setLoaded] = useState<Record<string, string>>({})
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set())
  const wanted = clusters.flatMap(({ storyId, primary, storyItems }) => {
    if (!storyId || !expandedStoryIds.has(storyId)) return []
    const itemIds = storyItems.flatMap(({ id }) => (contentHtml[id] === undefined ? [id] : []))
    if (itemIds.length === 0) return []
    return [{ key: `${storyId}:${itemIds.join()}`, storyId, primaryId: primary.id, itemIds }]
  })

  const loadWanted = useEffectEvent(() => {
    for (const { key, storyId, primaryId } of wanted) {
      if (requested.current.has(key)) continue
      requested.current.add(key)
      getStoryMemberPage(storyId, { excludeItemId: primaryId })
        .then(page => {
          setLoaded(previous => ({ ...previous, ...page.rss_feed_item_content_html }))
          setSettled(previous => new Set(previous).add(key))
        })
        .catch((err: unknown) => {
          // Closing and reopening the related articles retries.
          requested.current.delete(key)
          onError(err, {
            fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
          })
        })
    }
  })
  const wantedKey = wanted.map(({ key }) => key).join()
  useEffect(() => {
    loadWanted()
  }, [wantedKey])

  return {
    contentHtml: { ...loaded, ...contentHtml },
    pendingIds: new Set(wanted.flatMap(({ key, itemIds }) => (settled.has(key) ? [] : itemIds))),
  }
}
