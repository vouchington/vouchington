'use client'

import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import { useContentLimits } from '@/hooks/use-content-limits'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'
import { passedInlineReadBoundary } from './inline-read-boundary'
import { createInlineScrollIntent } from './inline-scroll-intent'

type Boundary = Parameters<typeof passedInlineReadBoundary>[1]
type TrackedEnd = { id: string; previous?: Boundary }

// The first observer callback can arrive after the reader has already scrolled the end away, so the
// starting position is measured when tracking begins.
function measureBoundary(target: Element): Boundary {
  const { top, bottom } = target.getBoundingClientRect()
  return { visible: bottom > 0 && top < window.innerHeight, bottom }
}

export function useInlineReadTracking(enabled: boolean, onRead: (id: string) => void) {
  const reader = useRef<IntersectionObserver | null>(null)
  const ends = useRef(new Map<Element, TrackedEnd>())
  const markRead = useEffectEvent(onRead)
  const { scroll_window_ms, max_jump_percent } = useContentLimits()?.reader ?? DEFAULT_READER_LIMITS

  useEffect(() => {
    if (!enabled) return
    const tracked = ends.current
    const intent = createInlineScrollIntent(scroll_window_ms)
    const touch = (event: TouchEvent) => intent.start(event, window.scrollY)
    const scroll = (event: Event) => intent.scroll(event, window.scrollY, window.innerHeight)
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && event.deltaY > 0) intent.start(event)
      else intent.reset()
    }
    const keydown = (event: KeyboardEvent) => {
      // Arrow Down is continuous scrolling. Page jumps and list shortcuts clear the gesture.
      intent.reset()
      if (event.key === 'ArrowDown') intent.start(event)
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const end = tracked.get(entry.target)
        if (!end) continue
        const current = { visible: entry.isIntersecting, bottom: entry.boundingClientRect.bottom }
        const fromUserScroll = intent.recent(entry.time)
        if (
          passedInlineReadBoundary(
            end.previous,
            current,
            fromUserScroll,
            window.innerHeight,
            max_jump_percent,
          )
        ) {
          markRead(end.id)
        }
        end.previous = current
      }
    })
    reader.current = observer
    for (const [target, end] of tracked) {
      end.previous = measureBoundary(target)
      observer.observe(target)
    }
    window.addEventListener('wheel', wheel, { passive: true })
    window.addEventListener('touchmove', touch, { passive: true })
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('scrollend', intent.finish)
    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- Observes native ArrowDown scrolling without binding a shortcut or cancelling input.
    window.addEventListener('keydown', keydown, { capture: true })
    window.addEventListener('popstate', intent.reset)
    return () => {
      observer.disconnect()
      reader.current = null
      for (const end of tracked.values()) end.previous = undefined
      window.removeEventListener('wheel', wheel)
      window.removeEventListener('touchmove', touch)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('scrollend', intent.finish)
      window.removeEventListener('keydown', keydown, { capture: true })
      window.removeEventListener('popstate', intent.reset)
    }
  }, [enabled, scroll_window_ms, max_jump_percent])

  return useCallback((id: string, target: Element) => {
    const observer = reader.current
    ends.current.set(target, { id, previous: observer ? measureBoundary(target) : undefined })
    observer?.observe(target)
    return () => {
      ends.current.delete(target)
      reader.current?.unobserve(target)
    }
  }, [])
}
