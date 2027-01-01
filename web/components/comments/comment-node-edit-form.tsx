'use client'

import { useCommentDraft } from './use-comment-draft'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CharacterLimitError } from '@/components/shared/character-limit-error'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { usePostMarkdownLimit } from '@/hooks/use-post-markdown-limit'
import { getPostMarkdownLimitDisplayMessages } from '@/lib/api/post-markdown-limit-message'
import { updatePost } from '@/lib/api/client/post-mutations'
import onError, { onSuccess } from '@/lib/on-error'
import type { Post } from '@/types/posts'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommentNodeEditForm({
  post,
  session,
  onSave,
  onSavedClose,
  onCancel,
}: {
  post: Post
  session?: symbol
  onSave: (updatedPost: Post) => void
  onSavedClose?: () => void
  onCancel: () => void
}) {
  const t = useTranslations()
  const { markdown, setMarkdown, write, discard, guard } = useCommentDraft(
    `edit:${post.id}`,
    post.markdown ?? '',
    onCancel,
    session,
  )
  const { isSubmitting } = write
  const textareaId = useId()
  const markdownLimit = usePostMarkdownLimit(markdown.trim(), post.markdown)

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!markdown.trim() || markdownLimit.isTooLong || write.busy) return
    const { hasNewDraft, success, failure } = write.begin()
    try {
      const { post: updatedPost } = await updatePost(post.id, { markdown: markdown.trim() })
      success()
      onSuccess(t('extracted.comments.commentNodeEditForm.commentUpdated_651de1d5'))
      onSave(updatedPost)
      if (!hasNewDraft.current) onSavedClose?.()
    } catch (err) {
      failure()
      onError(err, {
        fallback: t('extracted.comments.commentNodeEditForm.failedToSaveComment_78443791'),
        displayMessageByCode: getPostMarkdownLimitDisplayMessages(t, err),
        tags: { form: 'comment-edit' },
      })
    } finally {
      write.end()
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='mb-2 space-y-2'
      data-pw='comment-edit-form'
    >
      <UnsavedChangesGuard dirty={guard} />
      <Label
        htmlFor={textareaId}
        className='sr-only'
      >
        {t('extracted.comments.commentNodeEditForm.editComment_4f346f77')}
      </Label>
      <Textarea
        id={textareaId}
        name='comment'
        value={markdown}
        onChange={e => setMarkdown(e.target.value)}
        rows={3}
        disabled={isSubmitting}
        className='w-full'
        dir='auto'
        aria-invalid={markdownLimit.isTooLong}
        aria-describedby={`${textareaId}-limit`}
        data-pw='comment-edit-textarea'
      />
      {markdownLimit.max !== undefined && (
        <CharacterLimitError
          id={`${textareaId}-limit`}
          value={markdown.trim()}
          max={markdownLimit.max}
        />
      )}
      <div className='flex items-center gap-2'>
        <Button
          type='submit'
          size='sm'
          loading={write.busy}
          disabled={!markdown.trim() || markdownLimit.isTooLong || write.busy}
          data-pw='comment-edit-save-button'
        >
          {write.busy
            ? t('extracted.comments.commentNodeEditForm.saving_dc85af8f')
            : t('extracted.comments.commentNodeEditForm.save_1509f561')}
        </Button>
        <Button
          data-pw='comment-node-edit-form-cancel'
          type='button'
          variant='ghost'
          size='sm'
          onClick={discard}
          disabled={isSubmitting}
        >
          {t('extracted.comments.commentNodeEditForm.cancel_19766ed6')}
        </Button>
      </div>
    </form>
  )
}
