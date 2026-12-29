'use client'

import { createContext, createRef, use, useImperativeHandle, useState, type RefObject } from 'react'

type WriteKey = string | symbol
type Write = RefObject<boolean | null>

// The request outlives the form when the writer closes a reply or collapses a thread.
export function useCommentWrites() {
  const [pending, setPending] = useState(new Map<WriteKey, Write>())
  function setWrite(key: WriteKey, write: Write | null) {
    setPending(current => {
      const next = new Map(current)
      if (write) next.set(key, write)
      else next.delete(key)
      return next
    })
  }
  return { pending, setWrite }
}

export const CommentWrites = createContext<ReturnType<typeof useCommentWrites> | null>(null)

export function useCommentWrite(key: WriteKey, dirty: boolean) {
  const writes = use(CommentWrites)
  const pending = writes?.pending.get(key)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Only an edited replacement keeps the editor open. An unmounted form clears the ref.
  useImperativeHandle(pending ?? null, () => !isSubmitting && dirty, [isSubmitting, dirty])

  function begin() {
    const hasNewDraft = createRef<boolean>()
    writes?.setWrite(key, hasNewDraft)
    setIsSubmitting(true)
    return hasNewDraft
  }

  function end() {
    writes?.setWrite(key, null)
    setIsSubmitting(false)
  }

  return { begin, end, isSubmitting, busy: isSubmitting || !!pending }
}

// Collapsing this row keeps the edit session. Opening a new edit gets its own save.
export function useCommentEdit() {
  const [session, setSession] = useState<symbol | null>(null)
  return {
    start: () => setSession(Symbol('edit')),
    form: session && {
      session,
      onSavedClose: () => setSession(current => (current === session ? null : current)),
      onCancel: () => setSession(null),
    },
  }
}
