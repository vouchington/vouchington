import { useEffect, useState } from 'react'
import { RSS_ITEM_HIDDEN_EVENT } from '@/lib/rss-item-modal'

export function useHiddenNewsItems(keepHiddenItems = false) {
  const [hiddenItemIds, setHiddenItemIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (keepHiddenItems) return
    function onItemHidden(event: Event) {
      if (!(event instanceof CustomEvent) || typeof event.detail?.id !== 'string') return
      setHiddenItemIds(prev => new Set<string>([...prev, event.detail.id]))
    }
    window.addEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
    return () => window.removeEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
  }, [keepHiddenItems])
  return hiddenItemIds
}
