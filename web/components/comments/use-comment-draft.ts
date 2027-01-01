'use client'

import { createContext, use, useState, type SetStateAction } from 'react'
import { useCommentWrite } from './use-comment-write'

interface Draft {
  markdown: string
  anonymous: boolean
  quote: string
  pending?: boolean
}

export function useCommentDrafts() {
  const [entries, setEntries] = useState(new Map<string, Draft>())
  function update(key: string, draft?: Draft, expected?: Draft) {
    setEntries(current => {
      if (expected && current.get(key) !== expected) return current
      const next = new Map(current)
      if (draft) next.set(key, draft)
      else next.delete(key)
      return next
    })
  }
  return { entries, update }
}

export const CommentDraftContext = createContext<ReturnType<typeof useCommentDrafts> | null>(null)

export function useCommentDraft(
  key: string,
  initial: string,
  onCancel?: () => void,
  session?: symbol,
) {
  const tree = use(CommentDraftContext)
  const local = useCommentDrafts()
  const { entries, update } = tree ?? local
  const held = entries.get(key)
  const quote = key.startsWith('reply:') ? initial : ''
  const write = useCommentWrite(session ?? key, !!held && !held.pending)
  // A reopened editor can start a replacement while the earlier request is pending.
  const draft = held?.pending && !write.isSubmitting ? undefined : held
  const markdown =
    draft && quote && draft.quote !== quote && !draft.markdown.includes(quote)
      ? quote + draft.markdown
      : (draft?.markdown ?? initial)
  const isAnonymous = draft?.anonymous ?? false
  function change(text: string, anonymous: boolean) {
    update(key, text !== initial || anonymous ? { markdown: text, anonymous, quote } : undefined)
  }
  function setMarkdown(value: SetStateAction<string>) {
    change(typeof value === 'function' ? value(markdown) : value, isAnonymous)
  }
  function setIsAnonymous(value: boolean) {
    change(markdown, value)
  }
  function discard() {
    update(key)
    onCancel?.()
  }
  function begin() {
    const hasNewDraft = write.begin()
    const submitted = { markdown, anonymous: isAnonymous, quote, pending: true }
    update(key, markdown !== initial || isAnonymous ? submitted : undefined)
    // A later draft or explicit discard wins over either outcome of this request.
    return {
      hasNewDraft,
      success: () => update(key, undefined, submitted),
      failure: () => update(key, { markdown, anonymous: isAnonymous, quote }, submitted),
    }
  }
  return {
    markdown,
    setMarkdown,
    isAnonymous,
    setIsAnonymous,
    discard,
    write: { ...write, begin },
    guard: !tree && !!held,
  }
}
