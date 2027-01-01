'use client'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { cn } from '@/lib/utils'
import { useLayoutEffect, useRef } from 'react'
import { CommentWrites, useCommentWrites } from './use-comment-write'
import { ActiveReplyEditor, type ReplyEditor } from './use-reply-quote'
import { CommentReveals } from './comment-fold'
import { CommentNode } from './comment-node'
import { CommentReplyForm } from './comment-reply-form'
import { buildQuoteMarkdown } from './comment-tree-utils'
import { useCommentTreeState } from './use-comment-tree-state'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useAuth } from '@/lib/auth/context'
import type { CommentTreeViewModel } from './comment-tree-view-model'
import type { Post } from '@/types/posts'
import { useTranslations } from '@/lib/i18n/use-translations'

interface CommentTreeProps {
  data: CommentTreeViewModel
  rootPostId: string
  rootPostSlug?: string | null
  rootPostType: string
  rootLockedAt: string | null
  isAdmin: boolean
  hideDownCount: boolean
  /** Replaces "Comments", for a page that shows the comment count here. */
  heading?: string
}

export function CommentTree({
  data,
  rootPostId,
  rootPostSlug,
  rootPostType,
  rootLockedAt,
  isAdmin,
  hideDownCount,
  heading,
}: CommentTreeProps) {
  const t = useTranslations()
  const { currentUser } = useAuth()
  const currentUserId = currentUser?.id ?? null
  const comments = useCommentTreeState({ currentUserId, data, isAdmin, rootPostId })
  const isThreadLocked = rootLockedAt != null
  const hydrated = useDidHydrate()

  const writes = useCommentWrites()
  const editor = useRef<ReplyEditor>(null)
  // Collapsing or locking a comment remounts the editor without a new Quote press.
  useLayoutEffect(() => {
    if (comments.reply?.quoteMarkdown) editor.current?.focus()
  }, [comments.reply])

  function handleQuote(comment: Post) {
    if (isThreadLocked || comment.locked_at != null) return
    const quoteMarkdown = buildQuoteMarkdown(comment, rootPostType, rootPostId, rootPostSlug)
    if (editor.current?.parentId === comment.id) {
      editor.current.insertQuote(quoteMarkdown)
      return
    }
    comments.setReply({ id: comment.id, quoteMarkdown })
  }

  return (
    <CommentReveals key={JSON.stringify([currentUserId, rootPostId])}>
      <div
        data-pw='comment-tree'
        data-hydrated={hydrated ? 'true' : 'false'}
        className='space-y-4'
      >
        <div className='flex items-center justify-between'>
          <h2
            className='text-lg font-semibold'
            data-pw='comments-heading'
          >
            {heading ?? t('extracted.comments.commentTree.comments_355f79f2')}
          </h2>
          <Select
            value={comments.sort}
            onValueChange={value => comments.setSort(value as 'new' | 'best')}
          >
            <SelectTrigger
              aria-label={t('extracted.comments.commentTree.sortComments_dc63c010')}
              className={cn('w-32', FILTER_CONTROL_HEIGHT)}
              data-pw='comments-sort-trigger'
            >
              <SelectValue placeholder={t('extracted.comments.commentTree.sort_bec69036')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                value='best'
                data-pw='comments-sort-option-best'
              >
                {t('extracted.comments.commentTree.best_c47d21c6')}
              </SelectItem>
              <SelectItem
                value='new'
                data-pw='comments-sort-option-new'
              >
                {t('extracted.comments.commentTree.new_18fdd549')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {!isThreadLocked && (
          <CommentReplyForm
            key='root-reply'
            parentId={rootPostId}
            rootId={rootPostId}
            onSuccess={(comment, html) => comments.handleCommentAdded(rootPostId, comment, html)}
            placeholder={t('extracted.comments.commentTree.whatAreYourThoughts_3c9256e9')}
            initialMarkdown=''
            dataPw='root-comment-textarea'
          />
        )}

        <CommentWrites value={writes}>
          <ActiveReplyEditor value={editor}>
            <div className='space-y-1'>
              {comments.commentNodes.map(node => (
                <CommentNode
                  key={node.post.id}
                  node={node}
                  depth={0}
                  rootPostId={rootPostId}
                  rootPostSlug={rootPostSlug}
                  rootPostType={rootPostType}
                  collapsedIds={comments.collapsedIds}
                  replyToId={comments.reply?.id ?? null}
                  quoteMarkdown={comments.reply?.quoteMarkdown ?? ''}
                  onToggleCollapse={comments.handleToggleCollapse}
                  onToggleReply={id => {
                    if (id !== null) comments.setReply({ id, quoteMarkdown: '' })
                    // A reopened reply has a new identity, even on the same comment.
                    else comments.setReply(current => (current === comments.reply ? null : current))
                  }}
                  onCommentAdded={comments.handleCommentAdded}
                  onCommentChanged={comments.handleCommentChanged}
                  onQuote={handleQuote}
                  isAdmin={isAdmin}
                  isThreadLocked={isThreadLocked}
                  hideDownCount={hideDownCount}
                  moreRepliesIds={comments.moreRepliesIds}
                  onLoadMoreReplies={comments.handleLoadMoreReplies}
                />
              ))}
            </div>
          </ActiveReplyEditor>
        </CommentWrites>
      </div>
    </CommentReveals>
  )
}
