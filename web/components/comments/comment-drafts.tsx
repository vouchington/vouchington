'use client'

import { useMemo, type ReactNode } from 'react'
import { Drafts, type Draft } from './use-comment-draft'
import { CommentWrites, useCommentWrites } from './use-comment-write'

// A viewer's tree owns these drafts. Switching targets and folding threads both
// unmount editors. Only cancellation and submission should clear a draft.
export function CommentDrafts({ children }: { children: ReactNode }) {
  const drafts = useMemo(() => new Map<string, Draft>(), [])
  const writes = useCommentWrites()
  return (
    <Drafts value={drafts}>
      <CommentWrites value={writes}>{children}</CommentWrites>
    </Drafts>
  )
}
