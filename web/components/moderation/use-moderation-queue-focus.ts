'use client'

import { useEffect, useRef } from 'react'

/** Moves a lost keyboard focus to the active item, or to `data-moderation-queue-end` after the last. */
export function useModerationQueueFocus(activeKey: string | null) {
  const previousKey = useRef<string | null>(null)
  useEffect(() => {
    const hadItem = previousKey.current !== null
    previousKey.current = activeKey
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- the item to focus exists only after the queue has rendered
    if ((!activeKey && !hadItem) || document.activeElement !== document.body) return

    // After the last item, the focus goes to the part of the page that says the queue is empty.
    const target = document.querySelector<HTMLElement>(
      activeKey
        ? `[data-moderation-queue-key="${activeKey}"]`
        : '[data-moderation-queue-end]:not([hidden])',
    )
    target?.focus({ preventScroll: true })
  }, [activeKey])
}
