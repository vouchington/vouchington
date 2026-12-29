import { useEffect } from 'react'
import { recordModal } from '@/lib/api/client/reader-interaction'
import { RSS_ITEM_HIDDEN_EVENT } from '@/lib/rss-item-modal'

export function useHiddenArticle(
  currentItemId: string,
  effectiveNextUrl: string | null | undefined,
  navigateNext: () => boolean,
  navigateClose: () => void,
) {
  useEffect(() => {
    function onItemHidden(event: Event) {
      if (!(event instanceof CustomEvent) || typeof event.detail?.id !== 'string') return
      if (event.detail.id !== currentItemId) return
      if (!effectiveNextUrl || !navigateNext()) {
        navigateClose()
        recordModal('close', currentItemId, 'button')
      }
    }
    window.addEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
    return () => window.removeEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
  }, [currentItemId, effectiveNextUrl, navigateNext, navigateClose])
}

export function modalInteractions(itemId: string) {
  return {
    onOpenAutoFocus: () => recordModal('open', itemId, 'click'),
    onCloseButtonClick: () => recordModal('close', itemId, 'button'),
    onEscapeKeyDown: () => recordModal('close', itemId, 'key'),
    onInteractOutside: (event: CustomEvent<{ originalEvent: PointerEvent | FocusEvent }>) => {
      // Radix and the toast guard can cancel an outside dismissal.
      if (!event.defaultPrevented && 'button' in event.detail.originalEvent)
        recordModal('close', itemId, 'click')
    },
  }
}
