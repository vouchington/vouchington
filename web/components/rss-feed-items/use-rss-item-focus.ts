import { useRef, useEffect } from 'react'
export function useRssItemFocus(currentItemId: string) {
  const previousButtonRef = useRef<HTMLButtonElement>(null)
  const nextButtonRef = useRef<HTMLButtonElement>(null)
  const pendingFocusDirectionRef = useRef<'previous' | 'next' | null>(null)
  useEffect(() => {
    const dir = pendingFocusDirectionRef.current
    if (!dir) return undefined
    pendingFocusDirectionRef.current = null
    const [target, opposite] =
      dir === 'previous' ? [previousButtonRef, nextButtonRef] : [nextButtonRef, previousButtonRef]
    if (target.current?.disabled) {
      opposite.current?.focus()
      return undefined
    }
    const id = requestAnimationFrame(() => target.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [currentItemId])

  return { previousButtonRef, nextButtonRef, pendingFocusDirectionRef }
}
