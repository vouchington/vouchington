'use client'

import { useState } from 'react'
import { useRowFocus } from '@vouchington/react-focus'

export function useReferralRemovalPrompts(
  editingId: string | null,
  loadingIds: ReadonlySet<string>,
) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())
  // Several prompts can be visible, but only the one the user reached owns focus recovery.
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const rowFocus = useRowFocus({
    editingId,
    confirmingId,
    acting:
      confirmingId && loadingIds.has(`delete-${confirmingId}`)
        ? { rowId: confirmingId, selector: '[data-focus-return]:not(:disabled)' }
        : null,
  })

  function open(id: string) {
    setIds(current => (current.has(id) ? current : new Set(current).add(id)))
    setConfirmingId(id)
  }

  function close(id: string) {
    setIds(current => {
      const remaining = new Set(current)
      remaining.delete(id)
      return remaining
    })
    setConfirmingId(current => (current === id ? null : current))
  }

  return { rowFocus, removals: { ids, open, close } }
}
