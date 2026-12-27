'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { PostDetailTabs } from './post-detail-tabs'

import { PublishedCommentDeleted } from '@/components/comments/published-comment-deleted'

export function DiscussionTabs({
  snapshot,
  children,
  ...props
}: {
  snapshot: { count: number | null }
  postType: string
  postId: string
  isAuthenticated: boolean
  children: ReactNode
}) {
  // A new server render supplies a fresh total, even when the number hasn't changed.
  const [deleted, setDeleted] = useState({ snapshot, ids: new Set<string>() })
  const removed = deleted.snapshot === snapshot ? deleted.ids.size : 0
  const recordDeletion = useCallback(
    (id: string) => {
      setDeleted(previous => ({
        snapshot,
        ids: new Set(previous.snapshot === snapshot ? previous.ids : []).add(id),
      }))
    },
    [snapshot],
  )
  return (
    <PublishedCommentDeleted value={recordDeletion}>
      <PostDetailTabs
        {...props}
        activeTab='comments'
        commentCount={snapshot.count === null ? null : Math.max(0, snapshot.count - removed)}
      />
      {children}
    </PublishedCommentDeleted>
  )
}
