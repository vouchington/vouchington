import { useId, useLayoutEffect, useRef } from 'react'
import type { ImpressionFields } from '@ts-shared/utils/analytics-event'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'
import { queueEvent } from './events'

export type ReadingList = Pick<ImpressionFields, 'list_kind' | 'list_id'>

interface EarlyList {
  observer: IntersectionObserver
  pending: Element[]
  visible: (target: Element) => void
}

declare global {
  interface Window {
    takeImpressionList?: (id: string) => EarlyList | undefined
  }
}

export function useReaderImpressions(
  list: ReadingList | undefined,
  item_kind: ImpressionFields['item_kind'],
  resetKey: symbol | string,
  ids: readonly string[],
) {
  const id = useId()
  const roots = useRef(new Set<HTMLElement>())
  const articles = item_kind === 'rss_feed_item'
  const { list_kind, list_id } = list ?? {}
  const sync = useRef<((ids: readonly string[]) => void) | null>(null)

  useLayoutEffect(() => {
    if (
      !list_kind ||
      typeof IntersectionObserver === 'undefined' ||
      hasNavigatorGlobalPrivacyControl()
    )
      return
    const early = window.takeImpressionList?.(id)
    let rows = new Map<Element, string>()
    const seen = new Set<string>()
    let positions = new Map<string, number>()
    const visible = (target: Element) => {
      const item_id = rows.get(target)
      if (!item_id || seen.has(item_id)) return
      const position = positions.get(item_id)
      if (position === undefined) return
      seen.add(item_id)
      queueEvent({
        type: 'impression',
        list_kind,
        ...(list_id ? { list_id } : {}),
        item_kind,
        item_id,
        position,
      })
    }
    // Threshold zero also works for cards taller than the viewport.
    const observer =
      early?.observer ??
      new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          observer.unobserve(entry.target)
          visible(entry.target)
        }
      })
    if (early) early.visible = visible
    sync.current = currentIds => {
      positions = new Map(currentIds.map((value, index) => [value, index]))
      const targets = Array.from(roots.current).flatMap(root =>
        articles
          ? Array.from(root.querySelectorAll('[data-rss-item-id]'))
          : Array.from(root.children),
      )
      const previous = rows
      rows = new Map()
      targets.forEach((target, index) => {
        const item = articles ? target.getAttribute('data-rss-item-id') : currentIds[index]
        if (item && positions.has(item)) rows.set(target, item)
      })
      for (const target of previous.keys()) {
        if (!rows.has(target)) observer.unobserve(target)
      }
      for (const target of early?.pending.splice(0) ?? []) visible(target)
      for (const [target, item] of rows) {
        if (!seen.has(item) && previous.get(target) !== item) observer.observe(target)
      }
    }
    return () => {
      observer.disconnect()
      rows.clear()
      sync.current = null
    }
  }, [articles, id, item_kind, list_id, list_kind, resetKey])

  useLayoutEffect(() => sync.current?.(ids))
  return {
    id: list ? id : undefined,
    ref: (root: HTMLElement | null) => {
      if (!root) return
      const current = roots.current
      current.add(root)
      return () => {
        current.delete(root)
      }
    },
  }
}
