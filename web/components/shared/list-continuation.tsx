'use client'

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ListEnd } from './list-end'

interface ListContinuationProps {
  /** The list has another page, or loading one failed. */
  isShown: boolean
  /** Set by a list that loads the next page when this scrolls into view. */
  sentinelRef?: RefObject<HTMLDivElement | null>
  /** Says where the focus went, when "End of list" does not fit. */
  endLabel?: string
  children: ReactNode
}

/**
 * Holds the Load more or Retry button of a list. When the button goes while the person is on it, the
 * focus moves to the end of the list. A button that is disabled while it loads still counts. It stops
 * counting when the focus moves on, or on a press elsewhere.
 */
export function ListContinuation({
  isShown,
  sentinelRef,
  endLabel,
  children,
}: ListContinuationProps) {
  const ownRef = useRef<HTMLDivElement>(null)
  const wrapperRef = sentinelRef ?? ownRef
  const [hasFocus, setHasFocus] = useState(false)

  useEffect(() => {
    if (!hasFocus) return undefined
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && wrapperRef.current?.contains(event.target)) return
      setHasFocus(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [hasFocus, wrapperRef])

  if (!isShown) return hasFocus ? <ListEnd label={endLabel} /> : null
  return (
    <div
      ref={wrapperRef}
      onFocus={() => setHasFocus(true)}
      onBlur={event => {
        if (event.relatedTarget) setHasFocus(false)
      }}
    >
      {children}
    </div>
  )
}
