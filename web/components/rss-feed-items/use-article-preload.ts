import { useEffect } from 'react'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'

/** Loads the article view when the reader points at or focuses a link that opens an article. */
export function useArticlePreload() {
  useEffect(() => {
    const controller = new AbortController()
    const preload = ({ target }: Event) => {
      if (!(target instanceof Element) || !target.closest(`a[href*="${RSS_ITEM_PARAM}="]`)) return
      controller.abort()
      void import('./stepped-rss-article')
    }
    const { signal } = controller
    document.addEventListener('pointerover', preload, { signal, passive: true })
    document.addEventListener('focusin', preload, { signal })
    return () => controller.abort()
  }, [])
}
