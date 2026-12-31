'use client'

import { useRef, useState } from 'react'

/** Claim a row synchronously so a second handler cannot start before React disables its controls. */
export function useModerationActions<Action extends string>() {
  const pending = useRef(new Map<string, Action>())
  const [loading, setLoading] = useState<ReadonlyMap<string, Action>>(() => new Map())

  function begin(id: string, action: Action) {
    if (pending.current.has(id)) return false
    pending.current.set(id, action)
    setLoading(new Map(pending.current))
    return true
  }

  function finish(id: string) {
    pending.current.delete(id)
    setLoading(new Map(pending.current))
  }

  return { loading, begin, finish }
}
