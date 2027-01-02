'use client'

import { useCallback, useState, type ReactNode } from 'react'
import type { Post } from '@/types/posts'
import { PostDetailTabs } from './post-detail-tabs'

import {
  PublishedCommentChange,
  type PublishedChange,
} from '@/components/comments/published-comment-change'

export function DiscussionTabs({
  snapshot,
  audience,
  children,
  ...props
}: {
  snapshot: { count: number | null; capped?: boolean; updatedAt?: string | undefined }
  audience: Pick<Post, 'privacy' | 'broadcast' | 'archived_at'>
  postType: string
  postId: string
  isAuthenticated: boolean
  children: ReactNode
}) {
  // Public descendant metrics exclude archived roots and archived replies.
  const isPublic =
    !audience.archived_at && audience.privacy === 'public' && audience.broadcast === 'everyone'
  // Each server render replaces the baseline, which may still be cached.
  const [changes, setChanges] = useState({
    snapshot,
    added: new Set<string>(),
    deleted: new Set<string>(),
  })
  // A capped total is a minimum, so this viewer's own replies do not move it.
  const delta =
    isPublic && !snapshot.capped && changes.snapshot === snapshot
      ? changes.added.size - changes.deleted.size
      : 0
  const recordChange = useCallback<PublishedChange>(
    (action, post) => {
      if (post.archived_at) return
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
    <PublishedCommentChange value={isPublic ? recordChange : null}>
      <PostDetailTabs
        {...props}
        activeTab='comments'
        commentCount={snapshot.count === null ? null : Math.max(0, snapshot.count + delta)}
        commentCountCapped={snapshot.capped ?? false}
      />
      {children}
    </PublishedCommentChange>
  )
}
