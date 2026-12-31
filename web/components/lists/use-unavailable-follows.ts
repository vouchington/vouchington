'use client'

import { useState } from 'react'
import { useQueryScopedRemovals } from '@vouchington/api-client/paginated-list'
import { useRemovalFocus } from '@vouchington/react-focus'
import { unbookmarkEntity } from '@/lib/api/client/bookmarks'

export function useUnavailableFollows(ids: string[]) {
  const { removedIds, remove } = useQueryScopedRemovals(ids.join(','))
  const [pending, setPending] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const focus = useRemovalFocus(pending)
  // Keep the original numbers stable for focus and accessible labels as rows disappear.
  const rows = ids.flatMap((id, index) => (removedIds.has(id) ? [] : [{ id, number: index + 1 }]))

  async function unfollow(id: string, number: number) {
    setPending(String(number))
    setFailed(false)
    try {
      await unbookmarkEntity('list', id, 'follow')
      remove(id)
    } catch {
      setFailed(true)
    } finally {
      setPending(null)
    }
  }

  return { focus, pending, failed, rows, unfollow }
}
