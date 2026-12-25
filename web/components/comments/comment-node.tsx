// oxlint-disable max-lines -- it renders itself for replies, so a split would only pass the same props through another file
'use client'

import { ListContinuation } from '@/components/shared/list-continuation'
import { useRef, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import Link from 'next/link'
import { CommentNodeHeader } from './comment-node-header'
import { CommentNodeContent } from './comment-node-content'
import { CommentNodeActions } from './comment-node-actions'
import { CommentNodeReplyForm } from './comment-node-reply'
import { CommentNodeEditForm } from './comment-node-edit-form'
import type { CommentNodeProps } from './comment-node-types'
import type { Post } from '@/types/posts'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { useAuth } from '@/lib/auth/context'
import { Button } from '@/components/ui/button'
import { useRowFocus } from '@/hooks/use-row-focus'
import { useTranslations } from '@/lib/i18n/use-translations'

const MAX_DEPTH = 5

export function CommentNode({
  node,
  depth,
  rootPostId,
  rootPostSlug,
  rootPostType,
  collapsedIds,
  replyToId,
  quoteMarkdown,
  onToggleCollapse,
  onToggleReply,
  onCommentAdded,
  onCommentChanged,
  onQuote,
  isAdmin,
  isThreadLocked,
  hideDownCount = false,
  moreRepliesIds,
  onLoadMoreReplies,
}: CommentNodeProps) {
  const t = useTranslations()
  const { currentUser, isAuthenticated } = useAuth()
  const currentUserId = currentUser?.id ?? null
  const [localPost, setLocalPost] = useState<Post>(node.post)
  const [localHtml, setLocalHtml] = useState<string | null>(node.html)
  const [nodeLockedAt, setNodeLockedAt] = useState(node.post.locked_at)
  // A new lock state takes the page's copy without a remount, which would drop drafts in replies.
  if (nodeLockedAt !== node.post.locked_at) {
    setNodeLockedAt(node.post.locked_at)
    setLocalPost(node.post)
    setLocalHtml(node.html)
  }
  const latestEdit = useRef(0)
  const [isEditing, setIsEditing] = useState(false)
  const isReplying = replyToId === localPost.id
  const rowFocus = useRowFocus({
    editingId: isEditing ? localPost.id : null,
    confirmingId: null,
    // The open reply of any comment, so that moving it to another comment does not count as closing it.
    acting: replyToId ? { rowId: replyToId, selector: '[data-focus-opener]:not(:disabled)' } : null,
  })

  const { children } = node
  const isCollapsed = collapsedIds.has(localPost.id)
  const isDeleted = !!localPost.deleted_at || localPost.placeholder_state === 'deleted'
  const isUnmoderated = localPost.placeholder_state === 'unmoderated'
  const isPlaceholder = isDeleted || isUnmoderated
  const isReplyLocked = isThreadLocked || localPost.locked_at != null
  const permalink = `/${rootPostType}/${rootPostSlug || rootPostId}/comment/${localPost.id}`
  const reportEntityId =
    isAuthenticated &&
    !isPlaceholder &&
    currentUserId &&
    localPost.created_by &&
    currentUserId !== localPost.created_by.id
      ? localPost.id
      : undefined

  const username =
    localPost.created_by?.display_account?.name ||
    localPost.created_by?.username ||
    (localPost.is_anonymous
      ? t('extracted.comments.commentPermalink.anonymous_e7a8aa2d')
      : t('shared.user.deletedUser'))
  const isAnonymous = localPost.is_anonymous && !localPost.created_by

  // The tree may hold this comment too, and gives its copy back when the comment mounts again.
  function applyChange(changes: Partial<Post>, html?: string | null) {
    setLocalPost(prev => ({ ...prev, ...changes }))
    if (html !== undefined) setLocalHtml(html)
    onCommentChanged(node.post.id, changes, html)
  }

  function handleEditSave(updatedPost: Post) {
    // The edit response has no permission flags, so keep the ones the page loaded with.
    applyChange(updatedPost, null)
    setIsEditing(false)
    const edit = ++latestEdit.current
    previewMarkdown(updatedPost.markdown ?? '')
      .then(r => {
        // An older edit's preview can arrive after a newer one's.
        if (edit === latestEdit.current) applyChange({}, r.html)
      })
      .catch(Sentry.captureException)
  }

  function handleDeleted() {
    applyChange({ deleted_at: new Date().toISOString(), created_by: null })
  }

  function handleLockChange(isLocked: boolean) {
    applyChange({ locked_at: isLocked ? new Date().toISOString() : null })
  }

  return (
    <div
      className={depth > 0 ? 'border-l border-border pl-4' : ''}
      data-pw='comment-node'
      data-shortcut-row=''
    >
      <div className='py-1'>
        <CommentNodeHeader
          childrenCount={node.childrenCount ?? children.length}
          hideDownCount={hideDownCount}
          isAnonymous={isAnonymous}
          isCollapsed={isCollapsed}
          isDeleted={isDeleted}
          isUnmoderated={isUnmoderated}
          node={{ ...node, post: localPost }}
          onToggleCollapse={onToggleCollapse}
          permalink={permalink}
          reportEntityId={reportEntityId}
          username={username}
        />

        {!isCollapsed && (
          <>
            <div ref={rowFocus}>
              <div data-focus-row={localPost.id}>
                {isEditing ? (
                  <CommentNodeEditForm
                    post={localPost}
                    onSave={handleEditSave}
                    onCancel={() => setIsEditing(false)}
                  />
                ) : (
                  <CommentNodeContent
                    html={localHtml}
                    isDeleted={isDeleted}
                    isUnmoderated={isUnmoderated}
                    post={localPost}
                  />
                )}

                {!isPlaceholder && !isEditing && (
                  <CommentNodeActions
                    hideDownCount={hideDownCount}
                    isAdmin={isAdmin}
                    node={{ ...node, post: localPost }}
                    onQuote={onQuote}
                    onToggleReply={onToggleReply}
                    onStartEdit={() => setIsEditing(true)}
                    onDeleted={handleDeleted}
                    onLockChange={handleLockChange}
                    permalink={permalink}
                    replyToId={replyToId}
                    isThreadLocked={isThreadLocked}
                  />
                )}
              </div>
            </div>

            {!isReplyLocked && isReplying && (
              <CommentNodeReplyForm
                onCommentAdded={onCommentAdded}
                onToggleReply={onToggleReply}
                postId={localPost.id}
                quoteMarkdown={quoteMarkdown}
                rootPostId={rootPostId}
              />
            )}

            {children.length > 0 && (
              <div className='space-y-0'>
                {depth >= MAX_DEPTH ? (
                  <Link
                    prefetch={false}
                    href={permalink}
                    className='text-xs text-blue-600 hover:underline dark:text-blue-400'
                  >
                    {t('shared.counts.moreReplies', { count: children.length })}
                  </Link>
                ) : (
                  children.map(child => (
                    <CommentNode
                      key={child.post.id}
                      node={child}
                      depth={depth + 1}
                      rootPostId={rootPostId}
                      rootPostSlug={rootPostSlug}
                      rootPostType={rootPostType}
                      collapsedIds={collapsedIds}
                      replyToId={replyToId}
                      quoteMarkdown={quoteMarkdown}
                      onToggleCollapse={onToggleCollapse}
                      onToggleReply={onToggleReply}
                      onCommentAdded={onCommentAdded}
                      onCommentChanged={onCommentChanged}
                      onQuote={onQuote}
                      isAdmin={isAdmin}
                      isThreadLocked={isThreadLocked}
                      hideDownCount={hideDownCount}
                      moreRepliesIds={moreRepliesIds}
                      onLoadMoreReplies={onLoadMoreReplies}
                    />
                  ))
                )}
              </div>
            )}

            <ListContinuation isShown={moreRepliesIds?.has(localPost.id) ?? false}>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                onClick={() => onLoadMoreReplies?.(localPost.id)}
              >
                {t('extracted.comments.commentNode.loadMore_ac8991ef')}
              </Button>
            </ListContinuation>
          </>
        )}
      </div>
    </div>
  )
}
