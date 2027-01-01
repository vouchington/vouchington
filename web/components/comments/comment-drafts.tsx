'use client'

import { useMemo, type ReactNode } from 'react'
import { CommentDraftContext, type Draft } from './use-comment-draft'
import { CommentWrites, useCommentWrites } from './use-comment-write'

// A viewer's tree owns these drafts. Switching targets and folding threads both
// unmount editors. Only cancellation and submission should clear a draft.
export function CommentDrafts({ children }: { children: ReactNode }) {
  const drafts = useMemo(() => new Map<string, Draft>(), [])
  const writes = useCommentWrites()
  return (
    <CommentDraftContext value={drafts}>
      <CommentWrites value={writes}>{children}</CommentWrites>
    </CommentDraftContext>
  )
}
