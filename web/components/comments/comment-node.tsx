'use client'

import { ListContinuation } from '@/components/shared/list-continuation'
import { useLayoutEffect, useState } from 'react'
import Link from 'next/link'
import { CommentNodeHeader } from './comment-node-header'
import { CommentNodeContent } from './comment-node-content'
import { CommentNodeActions } from './comment-node-actions'
import { CommentNodeReplyForm } from './comment-node-reply'
import { CommentNodeEditForm } from './comment-node-edit-form'
import type { CommentNodeProps } from './comment-node-types'
import { useAuth } from '@/lib/auth/context'
import { Button } from '@/components/ui/button'
import { useRowFocus } from '@/hooks/use-row-focus'
import { useTranslations } from '@/lib/i18n/use-translations'

const MAX_DEPTH = 5

export function CommentNode(props: CommentNodeProps) {
  const { node, depth, rootPostId, replyToId, onCommentChanged, hideDownCount = false } = props
  const t = useTranslations()
  const { currentUser, isAuthenticated } = useAuth()
  const currentUserId = currentUser?.id ?? null
  const { children, post } = node
  const [isEditing, setIsEditing] = useState(false)
  const isReplying = replyToId === post.id
  const rowFocus = useRowFocus({
    editingId: isEditing ? post.id : null,
    confirmingId: null,
    // The open reply of any comment, so that moving it to another comment does not count as closing it.
    acting: replyToId ? { rowId: replyToId, selector: '[data-focus-opener]:not(:disabled)' } : null,
  })

  const [shown, setShown] = useState(false)
  useLayoutEffect(() => {
    if (shown) rowFocus.current?.focus()
  }, [shown, rowFocus])
  const isCollapsed = props.collapsedIds.has(post.id)
  const fold =
    !isCollapsed && isAuthenticated && !post.is_anonymous && !shown && post.comment_fold_reason
  const isDeleted = !!post.deleted_at || post.placeholder_state === 'deleted'
  const isUnmoderated = post.placeholder_state === 'unmoderated'
  const isPlaceholder = isDeleted || isUnmoderated
  const isReplyLocked = props.isThreadLocked || post.locked_at != null
  const permalink = `/${props.rootPostType}/${props.rootPostSlug || rootPostId}/comment/${post.id}`
  const reportEntityId =
    isAuthenticated &&
    !isPlaceholder &&
    currentUserId &&
    post.created_by &&
    currentUserId !== post.created_by.id
      ? post.id
      : undefined

  const username =
    post.created_by?.display_account?.name ||
    post.created_by?.username ||
    (post.is_anonymous
      ? t('extracted.comments.commentPermalink.anonymous_e7a8aa2d')
      : t('shared.user.deletedUser'))
  const isAnonymous = post.is_anonymous && !post.created_by

  return (
    <div
      className={depth > 0 ? 'border-l border-border pl-4' : ''}
      data-pw='comment-node'
      data-shortcut-row=''
    >
      <div className='py-1'>
        {fold ? (
          <div className='flex items-center gap-2 text-sm text-muted-foreground'>
            {fold === 'blocked' ? t('shared.comments.blocked') : t('shared.comments.muted')}
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={() => setShown(true)}
            >
              {t('shared.comments.show')}
            </Button>
          </div>
        ) : (
          <CommentNodeHeader
            childrenCount={node.childrenCount ?? children.length}
            hideDownCount={hideDownCount}
            isAnonymous={isAnonymous}
            isCollapsed={isCollapsed}
            isDeleted={isDeleted}
            isUnmoderated={isUnmoderated}
            node={node}
            onToggleCollapse={props.onToggleCollapse}
            permalink={permalink}
            reportEntityId={reportEntityId}
            username={username}
          />
        )}

        {!isCollapsed && (
          <>
            {!fold && (
              <div
                ref={rowFocus}
                tabIndex={-1}
                data-pw='comment-body'
              >
                <div data-focus-row={post.id}>
                  {isEditing ? (
                    <CommentNodeEditForm
                      post={post}
                      onSave={updated => {
                        onCommentChanged(post.id, { kind: 'edited', post: updated })
                        setIsEditing(false)
                      }}
                      onCancel={() => setIsEditing(false)}
                    />
                  ) : (
                    <CommentNodeContent
                      html={node.html}
                      isDeleted={isDeleted}
                      isUnmoderated={isUnmoderated}
                      post={post}
                    />
                  )}

                  {!isPlaceholder && !isEditing && (
                    <CommentNodeActions
                      hideDownCount={hideDownCount}
                      isAdmin={props.isAdmin}
                      node={node}
                      onQuote={props.onQuote}
                      onToggleReply={props.onToggleReply}
                      onStartEdit={() => setIsEditing(true)}
                      onDeleted={() => onCommentChanged(post.id, { kind: 'deleted' })}
                      onLockChange={isLocked =>
                        onCommentChanged(post.id, { kind: 'lock', isLocked })
                      }
                      onSaveChange={change => onCommentChanged(post.id, change)}
                      permalink={permalink}
                      replyToId={replyToId}
                      isThreadLocked={props.isThreadLocked}
                    />
                  )}
                </div>
              </div>
            )}

            {!fold && !isReplyLocked && isReplying && (
              <CommentNodeReplyForm
                onCommentAdded={props.onCommentAdded}
                onToggleReply={props.onToggleReply}
                postId={post.id}
                quoteMarkdown={props.quoteMarkdown}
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
                      {...props}
                      node={child}
                      depth={depth + 1}
                    />
                  ))
                )}
              </div>
            )}

            <ListContinuation isShown={props.moreRepliesIds?.has(post.id) ?? false}>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                onClick={() => props.onLoadMoreReplies?.(post.id)}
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
