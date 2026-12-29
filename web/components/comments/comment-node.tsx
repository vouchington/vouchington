'use client'

import { CommentWrites, useCommentEdit } from './use-comment-write'
import { useCommentFold } from './use-comment-fold'
import { FoldedComment } from './comment-fold'
import { ListContinuation } from '@/components/shared/list-continuation'
import { use, useLayoutEffect, useRef } from 'react'
import Link from 'next/link'
import { CommentNodeHeader } from './comment-node-header'
import { CommentNodeContent } from './comment-node-content'
import { CommentNodeActions } from './comment-node-actions'
import { PostingReply } from './posting-reply'
import { CommentNodeReplyForm } from './comment-node-reply'
import { CommentNodeEditForm } from './comment-node-edit-form'
import type { CommentNodeProps } from './comment-node-types'
import { useCommentAuthor } from './use-comment-author'
import { Button } from '@/components/ui/button'
import { useRowFocus } from '@vouchington/react-focus'
import { useTranslations } from '@/lib/i18n/use-translations'

const MAX_DEPTH = 5

export function CommentNode(props: CommentNodeProps) {
  const { node, depth, rootPostId, replyToId, onCommentChanged, hideDownCount = false } = props
  const t = useTranslations()
  const { children, post } = node
  const { form: edit, start } = useCommentEdit()
  const replyPosting = use(CommentWrites)?.pending.has(`reply:${post.id}`)
  const isCollapsed = props.collapsedIds.has(post.id)
  const isReplying = replyToId === post.id && !isCollapsed
  const rowFocus = useRowFocus({
    editingId: edit ? post.id : null,
    confirmingId: null,
    // The open reply of any comment, so that moving it to another comment does not count as closing it.
    acting: replyToId ? { rowId: replyToId, selector: '[data-focus-opener]:not(:disabled)' } : null,
  })

  const revealButton = useRef<HTMLButtonElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const expanding = useRef(false)
  const { reason, show } = useCommentFold(post)
  const requested = useRef(false)
  useLayoutEffect(() => {
    if (requested.current) rowFocus.current?.focus()
    requested.current = false
  }, [reason, rowFocus])
  useLayoutEffect(() => {
    if (!expanding.current) return
    if (!isCollapsed) {
      revealButton.current?.focus()
      expanding.current = !!revealButton.current
    } else if (document.activeElement === document.body) toggleRef.current?.focus()
  }, [isCollapsed])
  const isDeleted = !!post.deleted_at || post.placeholder_state === 'deleted'
  const isUnmoderated = post.placeholder_state === 'unmoderated'
  const isPlaceholder = isDeleted || isUnmoderated
  const isReplyLocked = props.isThreadLocked || post.locked_at != null
  const permalink = `/${props.rootPostType}/${props.rootPostSlug || rootPostId}/comment/${post.id}`
  const { isAuthenticated, username, isAnonymous, reportEntityId } = useCommentAuthor(
    post,
    isPlaceholder,
  )

  const fold = !isCollapsed && isAuthenticated && reason
  return (
    <div
      className={depth > 0 ? 'border-l border-border pl-4' : ''}
      data-pw='comment-node'
      data-shortcut-row=''
    >
      <div className='py-1'>
        {fold ? (
          <FoldedComment
            reason={fold}
            buttonRef={revealButton}
            onShow={() => {
              requested.current = true
              show()
            }}
          />
        ) : (
          <CommentNodeHeader
            toggleRef={toggleRef}
            trailing={replyPosting && !isReplying && <PostingReply />}
            childrenCount={node.childrenCount ?? children.length}
            hideDownCount={hideDownCount}
            isAnonymous={isAnonymous}
            isCollapsed={isCollapsed}
            isDeleted={isDeleted}
            isUnmoderated={isUnmoderated}
            node={node}
            onToggleCollapse={id => {
              expanding.current = isCollapsed
              props.onToggleCollapse(id)
            }}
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
                  {edit ? (
                    <CommentNodeEditForm
                      post={post}
                      {...edit}
                      onSave={updated =>
                        onCommentChanged(post.id, { kind: 'edited', post: updated })
                      }
                    />
                  ) : (
                    <CommentNodeContent
                      html={node.html}
                      isDeleted={isDeleted}
                      isUnmoderated={isUnmoderated}
                      post={post}
                    />
                  )}

                  {!isPlaceholder && !edit && (
                    <CommentNodeActions
                      hideDownCount={hideDownCount}
                      isAdmin={props.isAdmin}
                      node={node}
                      onQuote={replyPosting ? null : props.onQuote}
                      onToggleReply={props.onToggleReply}
                      onStartEdit={start}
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
                key={props.quoteMarkdown}
                parentUnavailable={isPlaceholder}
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
