'use client'

import { use } from 'react'
import { PublishedCommentChange } from './published-comment-change'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { ScoreVote } from '@/components/votes/score-vote'
import { clearPostVote, submitPostVote } from '@/lib/api/client/elections'
import { SaveButton } from '@/components/shared/save-button'
import { DeleteCommentButton } from './delete-comment-button'
import { PostLockButton } from '@/components/posts/post-lock-button'
import type { CommentNodeData } from './comment-tree-utils'
import type { CommentChange } from './comment-changes'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useAuth } from '@/lib/auth/context'
import type AdminModerationButtonComponent from '@/components/admin/admin-moderation-button'

const AdminModerationButton = dynamic<Parameters<typeof AdminModerationButtonComponent>[0]>(
  () => import('@/components/admin/admin-moderation-button'),
)

export function CommentNodeActions({
  hideDownCount,
  isAdmin,
  node,
  onQuote,
  onToggleReply,
  onStartEdit,
  onDeleted,
  onLockChange,
  onSaveChange,
  permalink,
  replyToId,
  isThreadLocked,
}: {
  hideDownCount: boolean
  isAdmin: boolean
  node: CommentNodeData
  onQuote: ((comment: CommentNodeData['post']) => void) | null
  onToggleReply: (id: string | null) => void
  onStartEdit: () => void
  onDeleted: () => void
  onLockChange: (isLocked: boolean) => void
  onSaveChange: (change: CommentChange) => void
  permalink: string
  replyToId: string | null
  isThreadLocked: boolean
}) {
  const t = useTranslations()
  const recordChange = use(PublishedCommentChange)
  const { currentUser, isAuthenticated } = useAuth()
  const currentUserId = currentUser?.id ?? null
  const { election, electionVote, moderationElections, moderations, post } = node
  const isOwner = !!currentUserId && post.created_by_id === currentUserId
  const isReplyLocked = isThreadLocked || post.locked_at != null
  /* c8 ignore start -- icon aliases are covered by Vitest; selected browser coverage does not visit comment actions */
  const EditIcon = EntityActionIcons.edit
  const QuoteIcon = EntityActionIcons.quote
  const ReplyIcon = EntityActionIcons.reply
  /* c8 ignore stop */
  return (
    <div className='mb-2 flex flex-wrap items-center gap-x-3 gap-y-1'>
      {election && (
        <ScoreVote
          entityType='comment'
          electionId={election.id}
          countUp={election.votes_count_up ?? 0}
          countDown={election.votes_count_down ?? 0}
          existingVoteChoice={
            electionVote?.choice as import('@/lib/api/client/elections').SentimentChoice | undefined
          }
          submitVote={(id, choice) =>
            submitPostVote(id, choice as import('@/lib/api/client/elections').SentimentChoice)
          }
          clearVote={clearPostVote}
          signedOut={!isAuthenticated}
          hideDownCount={hideDownCount}
          data-pw='comment-vote'
        />
      )}
      {!isReplyLocked && (
        <>
          <Button
            type='button'
            variant='ghost'
            onClick={() => onToggleReply(replyToId === post.id ? null : post.id)}
            className='inline-flex min-h-6 min-w-6 items-center p-0 text-xs text-muted-foreground hover:text-foreground'
            data-pw='comment-reply-button'
            data-focus-opener
          >
            <ReplyIcon
              data-icon='inline-start'
              className='!h-3 !w-3'
            />
            {t('extracted.comments.commentNodeActions.reply_c253f451')}
          </Button>
          <Button
            data-pw='comment-node-actions-quote'
            type='button'
            variant='ghost'
            aria-disabled={!onQuote}
            onClick={() => onQuote?.(post)}
            className='inline-flex min-h-6 min-w-6 items-center p-0 text-xs text-muted-foreground hover:text-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50'
          >
            <QuoteIcon
              data-icon='inline-start'
              className='!h-3 !w-3'
            />
            {t('extracted.comments.commentNodeActions.quote_eb4cdebd')}
          </Button>
        </>
      )}
      <Link
        prefetch={false}
        href={permalink}
        className='inline-flex min-h-6 items-center text-xs text-muted-foreground hover:text-foreground'
      >
        {t('extracted.comments.commentNodeActions.permalink_273a12af')}
      </Link>
      {isAuthenticated && (
        <SaveButton
          entityType='post'
          entityId={post.id}
          active={node.bookmarks?.['save'] ?? false}
          onActiveChange={isSaved => onSaveChange({ kind: 'saved', isSaved })}
          pending={node.isSaving ?? false}
          onPendingChange={isSaving => onSaveChange({ kind: 'saving', isSaving })}
          data-pw='comment-save-button'
        />
      )}
      {isAuthenticated && (isOwner || isAdmin) && post.can_edit_content && (
        <Button
          type='button'
          variant='ghost'
          onClick={onStartEdit}
          className='inline-flex min-h-6 min-w-6 items-center p-0 text-xs text-muted-foreground hover:text-foreground'
          data-pw='comment-edit-button'
          data-focus-return
        >
          <EditIcon
            data-icon='inline-start'
            className='!h-3 !w-3'
          />
          {t('extracted.comments.commentNodeActions.edit_464c4ffd')}
        </Button>
      )}
      {isAuthenticated && post.can_delete && (
        <DeleteCommentButton
          commentId={post.id}
          onDeleted={() => {
            onDeleted()
            if (post.clearance_status === 'approved') recordChange?.('deleted', post)
          }}
        />
      )}
      {isAuthenticated && post.can_lock && (
        <PostLockButton
          postIdOrSlug={post.id}
          lockedAt={post.locked_at}
          onLockChange={onLockChange}
        />
      )}
      {moderations !== undefined && (
        <AdminModerationButton
          moderations={moderations}
          elections={moderationElections}
          electionVotes={node.moderationElectionVotes}
        />
      )}
    </div>
  )
}
