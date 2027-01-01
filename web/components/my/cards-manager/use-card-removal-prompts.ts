'use client'

import { useState } from 'react'

/** Each card keeps its own prompt. Follow the one the keyboard user is interacting with. */
export function useCardRemovalPrompts() {
  const [prompts, setPrompts] = useState<{ ids: Set<string>; confirmingId: string | null }>({
    ids: new Set(),
    confirmingId: null,
  })

  function open(id: string) {
    setPrompts(previous => ({ ids: new Set(previous.ids).add(id), confirmingId: id }))
  }

  function focus(id: string) {
    setPrompts(previous =>
      previous.ids.has(id) && previous.confirmingId !== id
        ? { ...previous, confirmingId: id }
        : previous,
    )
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
    focus,
    close,
    has: (id: string) => prompts.ids.has(id),
  }
}
