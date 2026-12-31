'use client'

import { useState } from 'react'

/** Each card keeps its own prompt. Only the most recently opened one requests focus. */
export function useCardRemovalPrompts() {
  const [prompts, setPrompts] = useState<{ ids: Set<string>; confirmingId: string | null }>({
    ids: new Set(),
    confirmingId: null,
  })

  function open(id: string) {
    setPrompts(previous => ({ ids: new Set(previous.ids).add(id), confirmingId: id }))
  }

  function close(id: string) {
    setPrompts(previous => {
      const ids = new Set(previous.ids)
      ids.delete(id)
      return { ids, confirmingId: previous.confirmingId === id ? null : previous.confirmingId }
    })
  }

  return {
    confirmingId: prompts.confirmingId,
    open,
    close,
    has: (id: string) => prompts.ids.has(id),
  }
}
