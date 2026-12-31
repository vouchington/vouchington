'use client'

import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import { passedInlineReadBoundary } from './inline-read-boundary'

const SCROLL_INTENT_MS = 800
type Boundary = Parameters<typeof passedInlineReadBoundary>[1]
type TrackedEnd = { id: string; previous?: Boundary }

export function useInlineReadTracking(enabled: boolean, onRead: (id: string) => void) {
  const reader = useRef<IntersectionObserver | null>(null)
  const ends = useRef(new Map<Element, TrackedEnd>())
  const markRead = useEffectEvent(onRead)

  useEffect(() => {
    if (!enabled) return
    const tracked = ends.current
    let intentAt = Number.NEGATIVE_INFINITY
    const recordIntent = (event: Event) => {
      if (!event.isTrusted) return
      intentAt = event.timeStamp
    }
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && event.deltaY > 0) recordIntent(event)
    }
    const keydown = (event: KeyboardEvent) => {
      // Arrow Down is continuous scrolling. Page jumps and list shortcuts clear the gesture.
      intentAt = Number.NEGATIVE_INFINITY
      if (event.key === 'ArrowDown') recordIntent(event)
    }
    const disarm = () => {
      intentAt = Number.NEGATIVE_INFINITY
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const end = tracked.get(entry.target)
        if (!end) continue
        const current = { visible: entry.isIntersecting, bottom: entry.boundingClientRect.bottom }
        const fromUserScroll = entry.time >= intentAt && entry.time - intentAt <= SCROLL_INTENT_MS
        if (passedInlineReadBoundary(end.previous, current, fromUserScroll, window.innerHeight)) {
          markRead(end.id)
        }
        end.previous = current
      }
    })
    reader.current = observer
    for (const target of tracked.keys()) observer.observe(target)
    window.addEventListener('wheel', wheel, { passive: true })
    window.addEventListener('touchmove', recordIntent, { passive: true })
    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- Observes native ArrowDown scrolling without binding a shortcut or cancelling input.
    window.addEventListener('keydown', keydown, { capture: true })
    window.addEventListener('popstate', disarm)
    return () => {
      observer.disconnect()
      reader.current = null
      for (const end of tracked.values()) end.previous = undefined
      window.removeEventListener('wheel', wheel)
      window.removeEventListener('touchmove', recordIntent)
      window.removeEventListener('keydown', keydown, { capture: true })
      window.removeEventListener('popstate', disarm)
    }
  }, [enabled])

  return useCallback((id: string, target: Element) => {
    ends.current.set(target, { id })
    reader.current?.observe(target)
    return () => {
      ends.current.delete(target)
      reader.current?.unobserve(target)
    }
  }, [])
}
