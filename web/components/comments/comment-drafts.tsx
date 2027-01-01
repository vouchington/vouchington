'use client'

import type { ReactNode } from 'react'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { CommentDraftContext, useCommentDrafts } from './use-comment-draft'
import { CommentWrites, useCommentWrites } from './use-comment-write'

export function CommentDrafts({ children }: { children: ReactNode }) {
  const writes = useCommentWrites()
  return (
    <CommentWrites value={writes}>
      <DraftGuard>{children}</DraftGuard>
    </CommentWrites>
  )
}

// Keep one guard per tree, including while every editor with a draft is folded.
function DraftGuard({ children }: { children: ReactNode }) {
  const drafts = useCommentDrafts()
  return (
    <CommentDraftContext value={drafts}>
      <UnsavedChangesGuard dirty={drafts.entries.size > 0} />
      {children}
    </CommentDraftContext>
  )
}
