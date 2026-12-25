'use client'

import { useEffect, useRef } from 'react'

const QUEUE_ITEM = '[data-moderation-queue-key]'

interface FocusedItem {
  key: string
  /** Every item on the page when this one was focused, in order. */
  order: string[]
}

/**
 * Moves a lost keyboard focus to the active item. An item without shortcuts is never active, so when
 * such an item goes, the focus moves to the one after it, or else the one before it. After the last
 * item it moves to `data-moderation-queue-end`, the part of the page that says the queue is empty.
 */
export function useModerationQueueFocus(activeKey: string | null) {
  const previousKey = useRef<string | null>(null)
  const focusedItem = useRef<FocusedItem | null>(null)

  useEffect(() => {
    function onFocusIn(event: FocusEvent) {
      const item = event.target instanceof Element ? event.target.closest(QUEUE_ITEM) : null
      const key = item?.getAttribute('data-moderation-queue-key')
      focusedItem.current = key ? { key, order: queueKeys() } : null
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  // Runs after every render, because removing an item without shortcuts leaves `activeKey` as it was.
  useEffect(() => {
    const before = previousKey.current
    previousKey.current = activeKey
    const remaining = queueKeys()
    const focused = focusedItem.current
    const wasRemoved = focused !== null && !remaining.includes(focused.key)
    if (wasRemoved) focusedItem.current = null
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- the item to focus exists only after the queue has rendered
    if ((activeKey === before && !wasRemoved) || document.activeElement !== document.body) return

    const neighbor = wasRemoved ? findNeighbor(focused, remaining) : undefined
    const key = activeKey !== before && activeKey ? activeKey : (neighbor ?? activeKey)
    const target = document.querySelector<HTMLElement>(
      key ? `[data-moderation-queue-key="${key}"]` : '[data-moderation-queue-end]:not([hidden])',
    )
    target?.focus({ preventScroll: true })
  })
}

function queueKeys() {
  return Array.from(
    document.querySelectorAll<HTMLElement>(QUEUE_ITEM),
    item => item.dataset.moderationQueueKey ?? '',
  )
}

function findNeighbor({ key, order }: FocusedItem, remaining: string[]) {
  const index = order.indexOf(key)
  const stays = (other: string) => remaining.includes(other)
  return order.slice(index + 1).find(stays) ?? order.slice(0, index).findLast(stays)
}
