import { useLayoutEffect, useRef } from 'react'
import type { ImpressionFields } from '@ts-shared/utils/analytics-event'
import { useOptionalAuth } from '@/lib/auth/context'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'
import { queueEvent } from './events'

export type ReadingList = Pick<ImpressionFields, 'list_kind' | 'list_id'>

export function useReaderImpressions(
  list: ReadingList | undefined,
  item_kind: ImpressionFields['item_kind'],
  // Identifies the query, not its cursors: a row stays counted when a refresh moves them.
  queryKey: string,
  ids: readonly string[],
) {
  // Pinned and ordinary posts occupy separate containers in one community feed.
  const roots = useRef(new Set<HTMLElement>())
  const { list_kind, list_id } = list ?? {}
  const viewerId = useOptionalAuth()?.currentUser?.id
  const sync = useRef<((ids: readonly string[]) => void) | null>(null)

  useLayoutEffect(() => {
    if (
      !list_kind ||
      typeof IntersectionObserver === 'undefined' ||
      hasNavigatorGlobalPrivacyControl()
    )
      return
    let rows = new Map<Element, { item_id: string; position: number }>()
    const seen = new Set<string>()
    // Threshold zero includes cards taller than the viewport and an initial
    // observation reports server-rendered rows still visible at hydration.
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue
        observer.unobserve(target)
        const row = rows.get(target)
        if (!row || seen.has(row.item_id)) continue
        seen.add(row.item_id)
        queueEvent({
          type: 'impression',
          list_kind,
          ...(list_id ? { list_id } : {}),
          item_kind,
          ...row,
        })
      }
    })
    sync.current = currentIds => {
      const previous = rows
      rows = new Map()
      // Not registration order: a stable ref adds a container that mounts later, such as the
      // first pin, after the containers below it.
      const ordered = [...roots.current].toSorted((a, b) =>
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )
      for (const root of ordered) {
        // A cluster can contain multiple cards. Collapsed members remain mounted.
        if (item_kind === 'rss_feed_item') {
          for (const card of root.querySelectorAll<HTMLElement>('[data-rss-item-id]')) {
            const item_id = card.dataset.rssItemId
            if (item_id && !card.closest('[hidden]'))
              rows.set(card, { item_id, position: rows.size })
          }
        } else {
          for (const target of root.children) {
            const item_id = currentIds[rows.size]
            if (item_id) rows.set(target, { item_id, position: rows.size })
          }
        }
      }
      for (const target of previous.keys()) {
        if (!rows.has(target)) observer.unobserve(target)
      }
      for (const [target, { item_id }] of rows) {
        if (!seen.has(item_id) && previous.get(target)?.item_id !== item_id)
          observer.observe(target)
      }
    }
    return () => {
      observer.disconnect()
      rows.clear()
      sync.current = null
    }
  }, [item_kind, list_id, list_kind, queryKey, viewerId])

  useLayoutEffect(() => sync.current?.(ids))
  return (root: HTMLElement | null) => {
    if (!root) return
    const current = roots.current
    current.add(root)
    return () => {
      current.delete(root)
    }
  }
}
