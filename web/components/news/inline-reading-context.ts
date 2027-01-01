import { createContext } from 'react'

/** Set around a grouped list in the inline reading view. */
export const InlineReadingContext = createContext<{
  marked: ReadonlySet<string>
  observeEnd: (id: string, element: Element) => () => void
  contentHtml: Record<string, string>
  pendingIds: ReadonlySet<string>
} | null>(null)
