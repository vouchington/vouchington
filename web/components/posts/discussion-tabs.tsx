'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { PostDetailTabs } from './post-detail-tabs'

import {
  PublishedCommentChange,
  type PublishedChange,
} from '@/components/comments/published-comment-change'

export function DiscussionTabs({
  snapshot,
  children,
  ...props
}: {
  snapshot: { count: number | null; updatedAt?: string | undefined }
  postType: string
  postId: string
  isAuthenticated: boolean
  children: ReactNode
}) {
  // Each server render replaces the baseline, which may still be cached.
  const [changes, setChanges] = useState({
    snapshot,
    added: new Set<string>(),
    deleted: new Set<string>(),
  })
  const delta = changes.snapshot === snapshot ? changes.added.size - changes.deleted.size : 0
  const recordChange = useCallback<PublishedChange>(
    (action, post) => {
      setChanges(previous => {
        const current = previous.snapshot === snapshot ? previous : undefined
        const added = new Set(current?.added)
        const deleted = new Set(current?.deleted)
        // Later pages can include replies newer than every descendant in the total.
        const newer =
          snapshot.updatedAt && Date.parse(post.created_at) > Date.parse(snapshot.updatedAt)
        if (action === 'added') added.add(post.id)
        else if (added.has(post.id) || !newer) deleted.add(post.id)
        return { snapshot, added, deleted }
      })
    },
    [snapshot],
  )
  return (
    <PublishedCommentChange value={recordChange}>
      <PostDetailTabs
        {...props}
        activeTab='comments'
        commentCount={snapshot.count === null ? null : Math.max(0, snapshot.count + delta)}
      />
      {children}
    </PublishedCommentChange>
  )
}
