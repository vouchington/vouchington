import { Children, Suspense, type ReactNode } from 'react'

export interface SequentialProps {
  children: ReactNode
  fallback?: ReactNode
}

/** The boundaries alone, for a page that has already required a session. */
export function SequentialBoundaries({ children, fallback = null }: SequentialProps) {
  // oxlint-disable-next-line react/no-react-children -- sequential RSC loading needs React's opaque children handling.
  const elements = Children.toArray(children)
  if (elements.length === 0) return null

  // Build nested Suspense from inside out:
  // Suspense(fallback) → [Child1, Suspense(null) → [Child2, Suspense(null) → [Child3]]]
  let result: ReactNode = null
  for (let i = elements.length - 1; i >= 0; i--) {
    const boundary = i === 0 ? fallback : null
    result = (
      <Suspense fallback={boundary}>
        {elements[i]}
        {result}
      </Suspense>
    )
  }

  return result
}
