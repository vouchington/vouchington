'use client'

import { createContext, use, useLayoutEffect, useState } from 'react'

import { useCommentWrite } from './use-comment-write'

export interface Draft {
  markdown: string
  anonymous: boolean
  quote: string
}

export const CommentDraftContext = createContext<Map<string, Draft> | null>(null)

export function useCommentDraft(
  key: string,
  initial: string,
  onCancel?: () => void,
  session?: symbol,
) {
  const drafts = use(CommentDraftContext)
  const quote = key.startsWith('reply:') ? initial : ''
  const [markdown, setMarkdown] = useState(() => {
    const held = drafts?.get(key)
    if (!held) return initial
    if (quote && quote !== held.quote && !held.markdown.includes(quote))
      return quote + held.markdown
    return held.markdown
  })
  const [isAnonymous, setIsAnonymous] = useState(() => drafts?.get(key)?.anonymous ?? false)
  const dirty = markdown !== initial || isAnonymous
  function discard() {
    drafts?.delete(key)
    onCancel?.()
  }
  const write = useCommentWrite(session ?? key, dirty)
  const submitting = write.isSubmitting
  useLayoutEffect(() => {
    if (submitting || !dirty) drafts?.delete(key)
    else drafts?.set(key, { markdown, anonymous: isAnonymous, quote })
  }, [drafts, key, dirty, markdown, isAnonymous, submitting, quote])
  return { markdown, setMarkdown, isAnonymous, setIsAnonymous, discard, write }
}
