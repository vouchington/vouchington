'use client'
import { PublishedCommentChange } from './published-comment-change'
import { PostingReply } from './posting-reply'
import { useCommentWrite } from './use-comment-write'
import { useReplyQuote } from './use-reply-quote'
import { use, useId, useState } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CharacterLimitError } from '@/components/shared/character-limit-error'
import { usePostMarkdownLimit } from '@/hooks/use-post-markdown-limit'
import { getPostMarkdownLimitDisplayMessages } from '@/lib/api/post-markdown-limit-message'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { CommentAnonymousOption } from './comment-anonymous-option'
import { CommentReplyActions } from './comment-reply-actions'
import { CommentSignInPrompt } from './comment-sign-in-prompt'
import { CommentReplyPreview } from './comment-reply-preview'
import { useCommentReplyPreview } from './use-comment-reply-preview'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { useRecaptchaToken } from '@/hooks/use-recaptcha-token'
import { createPost } from '@/lib/api/client/post-mutations'
import { previewMarkdown } from '@/lib/api/client/markdown'
import onError, { onSuccess as notifySuccess } from '@/lib/on-error'
import { useAuth } from '@/lib/auth/context'
import type { Post } from '@/types/posts'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import {
  getContributionLimitDisplayMessages,
  readContributionQuotaError,
  type ContributionQuotaError,
} from '@/lib/api/contribution-limit-message'
import { ContributionQuotaAlert } from '@/components/shared/contribution-limit-alert'

interface CommentReplyFormProps {
  parentUnavailable?: boolean
  parentId: string
  rootId: string
  onSuccess: (comment: Post, html?: string) => void
  onSavedClose?: () => void
  onCancel?: () => void
  showCancel?: boolean
  placeholder?: string
  initialMarkdown?: string
  dataPw?: string
}
export function CommentReplyForm({
  parentUnavailable = false,
  parentId,
  rootId,
  onSuccess,
  onSavedClose,
  onCancel,
  showCancel = false,
  placeholder,
  initialMarkdown = '',
  dataPw = 'comment-reply-textarea',
}: CommentReplyFormProps) {
  const t = useTranslations()
  const recordChange = use(PublishedCommentChange)
  const uiLocale = useUiLocale()
  const resolvedPlaceholder =
    placeholder ?? t('extracted.comments.commentReplyForm.writeAComment_a89a1ed2')
  const { isAuthenticated } = useAuth()
  const [markdown, setMarkdown] = useState(initialMarkdown)
  const [isAnonymous, setIsAnonymous] = useState(false)
  const write = useCommentWrite(`reply:${parentId}`, markdown !== initialMarkdown || isAnonymous)
  const { isSubmitting } = write
  const [showPreview, setShowPreview] = useState(false)
  const [quotaError, setQuotaError] = useState<ContributionQuotaError | null>(null)
  // Mount Turnstile only for active editors.
  const [showTurnstile, setShowTurnstile] = useState(initialMarkdown.trim().length > 0)
  const turnstile = useTurnstileToken('posts.create')
  const recaptcha = useRecaptchaToken()
  const { previewHtml, previewLoading } = useCommentReplyPreview(showPreview, markdown, t)
  const textareaRef = useReplyQuote(parentId, isSubmitting, setMarkdown, setShowPreview)
  const textareaId = useId()
  const markdownLimit = usePostMarkdownLimit(markdown.trim())
  if (!isAuthenticated) return <CommentSignInPrompt />
  const canReply = !parentUnavailable && Boolean(markdown.trim()) && !markdownLimit.isTooLong
  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!canReply || write.busy) return
    setQuotaError(null)
    const hasNewDraft = write.begin()

    try {
      const recaptchaToken = await recaptcha.execute('create_comment')
      const { post: comment } = await createPost({
        post_type: 'comment',
        parent_post_id: parentId,
        root_post_id: rootId,
        markdown: markdown.trim(),
        is_anonymous: isAnonymous,
        cf_turnstile_response: turnstile.token ?? undefined,
        recaptcha_token: recaptchaToken ?? undefined,
      })
      let html: string | undefined
      try {
        html = comment.markdown ? (await previewMarkdown(comment.markdown)).html : undefined
      } catch {
        html = undefined
      }
      setShowPreview(false)
      setMarkdown('')
      setIsAnonymous(false)
      if (textareaRef.current) textareaRef.current.style.height = 'auto'
      notifySuccess(t('extracted.comments.commentReplyForm.commentPosted_f79769cc'))
      if (comment.clearance_status === 'approved') recordChange?.('added', comment)
      onSuccess(comment, html)
      if (!hasNewDraft.current) onSavedClose?.()
    } catch (err) {
      const quota = readContributionQuotaError(t, uiLocale, err, 'comment')
      if (quota) setQuotaError(quota)
      onError(err, {
        fallback: t('extracted.comments.commentReplyForm.failedToPostComment_791ab06b'),
        displayMessageByCode: {
          USER_REPLY_BLOCKED: t('shared.relationBlocked.reply'),
          ...getPostMarkdownLimitDisplayMessages(t, err),
          ...getContributionLimitDisplayMessages(t, uiLocale, err, 'comment'),
        },
        tags: { form: 'comment-reply' },
      })
    } finally {
      // The token was consumed by the backend's verification; get a fresh one.
      turnstile.reset()
      write.end()
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-2'
    >
      {write.busy && !isSubmitting && <PostingReply />}
      <UnsavedChangesGuard dirty={markdown.trim() !== initialMarkdown.trim()} />
      <Label
        htmlFor={textareaId}
        className='sr-only'
      >
        {t('extracted.comments.commentReplyForm.comment_44f5e3fb')}
      </Label>
      {showPreview ? (
        <CommentReplyPreview
          previewHtml={previewHtml}
          previewLoading={previewLoading}
        />
      ) : (
        <Textarea
          ref={textareaRef}
          id={textareaId}
          name='comment'
          value={markdown}
          onChange={e => {
            setMarkdown(e.target.value)
            if (quotaError) setQuotaError(null)
            e.currentTarget.style.setProperty('height', 'auto')
            e.currentTarget.style.setProperty('height', `${e.target.scrollHeight}px`)
          }}
          onFocus={() => setShowTurnstile(true)}
          placeholder={resolvedPlaceholder}
          rows={3}
          readOnly={parentUnavailable}
          disabled={isSubmitting}
          className='w-full resize-none'
          dir='auto'
          aria-invalid={markdownLimit.isTooLong}
          aria-describedby={`${textareaId}-limit`}
          data-pw={dataPw}
        />
      )}
      {markdownLimit.max !== undefined && (
        <CharacterLimitError
          id={`${textareaId}-limit`}
          value={markdown.trim()}
          max={markdownLimit.max}
        />
      )}
      {showTurnstile && <TurnstileField turnstile={turnstile} />}
      {quotaError && <ContributionQuotaAlert quotaError={quotaError} />}
      <CommentAnonymousOption
        id={`anonymous-comment-${parentId}`}
        checked={isAnonymous}
        onChange={setIsAnonymous}
        disabled={isSubmitting || parentUnavailable}
      />
      <CommentReplyActions
        canSubmit={canReply && !write.busy && Boolean(turnstile.token)}
        isSubmitting={isSubmitting}
        showPreview={showPreview}
        onTogglePreview={() => setShowPreview(p => !p)}
        showCancel={showCancel}
        onCancel={onCancel}
      />
    </form>
  )
}
