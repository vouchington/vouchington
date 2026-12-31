'use client'

import { useRef, useState, type SetStateAction } from 'react'
import { ApiError } from '@vouchington/api-client'

export type SomeDraft<T> = (test: (id: string, draft: T) => boolean) => boolean

/**
 * The edit drafts of a list that opens one row at a time. A row's draft is kept until it is
 * saved or cancelled, so opening another row does not lose it, even when its save then fails.
 */
export function useRowDrafts<T extends object>(emptyDraft: T) {
  // ast-grep-ignore: web-row-swap-needs-focus -- each list using this hook calls useRowFocus with this id
  const [editingId, setEditingId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState(new Map<string, T>())
  const uncertain = useRef(new Map<string, ReadonlySet<string>>())

  // A lost reply can leave the server ahead of the displayed row. On the next Save,
  // send the current values of those fields even if the user restored the original values.
  async function savePatch<Body extends object, Result>(
    id: string,
    body: Body,
    send: (id: string, body: Body) => Promise<Result>,
  ): Promise<Result> {
    try {
      return await send(id, body)
    } catch (err) {
      if (
        !(err instanceof ApiError) ||
        err.status >= 500 ||
        err.status === 408 ||
        err.status === 0
      ) {
        uncertain.current.set(id, new Set(Object.keys(body)))
      }
      throw err
    }
  }

  function retryFields(id: string) {
    return uncertain.current.get(id)
  }

  function open(id: string, savedValues: T) {
    setEditingId(id)
    setDrafts(previous => (previous.has(id) ? previous : new Map(previous).set(id, savedValues)))
  }

  function setDraft(action: SetStateAction<T>) {
    setDrafts(previous => {
      const draft = editingId === null ? undefined : previous.get(editingId)
      if (editingId === null || !draft) return previous
      return new Map(previous).set(editingId, typeof action === 'function' ? action(draft) : action)
    })
  }

  /** Drops the row's draft and closes the row, unless another row is open by now. */
  function discard(id: string) {
    uncertain.current.delete(id)
    setDrafts(previous => {
      const next = new Map(previous)
      next.delete(id)
      return next
    })
    setEditingId(current => (current === id ? null : current))
  }

  function updateAll(update: (draft: T) => T) {
    setDrafts(previous => new Map([...previous].map(([id, draft]) => [id, update(draft)])))
  }

  /** Whether any kept draft, open or not, passes the test. */
  const some: SomeDraft<T> = test => [...drafts].some(([id, draft]) => test(id, draft))

  return {
    savePatch,
    retryFields,
    some,
    editingId,
    draft: (editingId === null ? undefined : drafts.get(editingId)) ?? emptyDraft,
    open,
    setDraft,
    discard,
    updateAll,
  }
}
