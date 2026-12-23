'use client'

import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { ListEnd } from './list-end'

interface ListContinuationProps {
  /** The list has another page, or loading one failed. */
  isShown: boolean
  /** Watched by the list, to load the next page when it scrolls into view. */
  sentinelRef: RefObject<HTMLDivElement | null>
  children: ReactNode
}

/**
 * Holds the Load more or Retry button of a list. When the button goes while the person is on it, the
 * focus moves to the end of the list. A button that is disabled while it loads still counts. It stops
 * counting when the focus moves on, or on a press elsewhere.
 */
export function ListContinuation({ isShown, sentinelRef, children }: ListContinuationProps) {
  const [hasFocus, setHasFocus] = useState(false)

  useEffect(() => {
    if (!hasFocus) return undefined
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && sentinelRef.current?.contains(event.target)) return
      setHasFocus(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [hasFocus, sentinelRef])

  if (!isShown) return hasFocus ? <ListEnd /> : null
  return (
    <div
      ref={sentinelRef}
      onFocus={() => setHasFocus(true)}
      onBlur={event => {
        if (event.relatedTarget) setHasFocus(false)
      }}
      data-pw='infinite-scroll-sentinel'
    >
      {children}
    </div>
  )
}
