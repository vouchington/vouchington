import { EditRetry } from '@/lib/edit-retry'
import { uploadPostProof } from '@/lib/api/client/post-proof'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { getContributionLimitDisplayMessages } from '@/lib/api/contribution-limit-message'
import { getPostMarkdownLimitDisplayMessages } from '@/lib/api/post-markdown-limit-message'
import { useRef, useState } from 'react'
import { apiErrorText, isPostWriteConflict } from '@/lib/api/display-message'
import { ApiError } from '@vouchington/api-client'
import onError, { onSuccess } from '@/lib/on-error'
import { communityPendingPostsHref } from '@/lib/links/entity-href'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { PostSavedWithRatingError, submitPost, type SubmitPostInput } from './submission'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'
import { getExperienceApiFieldErrors, type ExperienceFieldErrors } from '../experience-validation'
import {
  IMAGE_PLACEMENT_LIMIT_MESSAGE,
  IMAGE_PLACEMENT_LIMIT_REACHED,
} from '@/lib/api/image-placement-limit'

export function usePostFormSubmit({
  communityPendingRedirectPath,
  communitySlug,
  isEdit,
  router,
  submitInput,
  onCaptchaConsumed,
  onExperienceFieldErrors,
  onSubmitted,
  proofFile,
}: {
  communityPendingRedirectPath?: string
  communitySlug?: string
  isEdit: boolean
  router: { push: (href: string) => void }
  submitInput: () => SubmitPostInput
  /**
   * Called when a terminal submit failure has consumed the Turnstile token, so the
   * caller can reset the widget and mint a fresh one. Not called for the
   * username-required retry path, where the backend rejects before verifying.
   */
  onCaptchaConsumed?: () => void
  /** Called when the API rejects structured data and names a field the form marks inline. */
  onExperienceFieldErrors?: (errors: ExperienceFieldErrors) => void
  onSubmitted?: (href: string) => void
  proofFile?: File | null
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const retry = useRef(new EditRetry())
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [usernameDialogOpen, setUsernameDialogOpen] = useState(false)
  const emailRecovery = useEmailVerificationRecovery()

  const handleSubmitPost = async () => {
    setIsSubmitting(true)
    let shouldResetSubmitting = true
    try {
      const saved = await submitPost(submitInput(), t, retry.current)
      shouldResetSubmitting = false
      let proofUploadFailed = false
      if (!isEdit && proofFile) {
        try {
          await uploadPostProof(saved.post.id, proofFile)
        } catch (err) {
          proofUploadFailed = true
          onError(new Error(t('shared.proof.postSavedUploadFailed'), { cause: err }), {
            fallback: t('shared.proof.postSavedUploadFailed'),
          })
        }
      }
      if (!proofUploadFailed)
        onSuccess(
          isEdit
            ? t('extracted.actions.postUpdated_986d5ca0')
            : t('extracted.actions.postCreated_307d3966'),
        )
      const pendingRedirectPath =
        communityPendingRedirectPath ??
        (communitySlug ? communityPendingPostsHref({ slug: communitySlug }) : undefined)
      const requiresCommunityReview =
        saved.communityPostReview?.approved_at === null &&
        saved.communityPostReview.rejected_at === null &&
        saved.communityPostReview.unpublished_at === null
      const href =
        !proofUploadFailed &&
        !isEdit &&
        communitySlug &&
        pendingRedirectPath &&
        (communityPendingRedirectPath || requiresCommunityReview)
          ? pendingRedirectPath
          : getCanonicalPostPath(saved.post)
      onSubmitted?.(href)
      setIsSaved(true)
      router.push(href)
    } catch (err) {
      shouldResetSubmitting = handleSubmitError(err, router)
    } finally {
      if (shouldResetSubmitting) setIsSubmitting(false)
    }
  }

  function handleSubmitError(err: unknown, route: typeof router): boolean {
    if (
      isEmailVerificationRequired(err) ||
      (err instanceof PostSavedWithRatingError && isEmailVerificationRequired(err.cause))
    ) {
      emailRecovery?.openEmailVerificationRecovery()
      return true
    }
    if (err instanceof PostSavedWithRatingError) {
      if (isPostWriteConflict(err.cause)) {
        onError(err.cause, {
          fallback: t('shared.requestError.ratingConflict'),
          useServerMessage: false,
          tags: { form: 'post-submit' },
        })
        return true
      }
      const reason = apiErrorText(err.cause, '')
      // Keep the saved-post context even when the API returns a validation reason.
      onError(err, {
        fallback: reason
          ? t('shared.requestError.ratingReason', { reason })
          : t('shared.requestError.rating'),
        tags: { form: 'post-submit' },
        skipSentry: true,
      })
      // A concurrent rating change can also leave a caption waiting to be saved.
      if (err.cause instanceof ApiError && err.cause.status === 409) return true
      setIsSaved(true)
      route.push(getCanonicalPostPath(err.saved))
      return false
    }
    if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
      // The backend rejects before any write, so the form is usable again behind the dialog.
      setUsernameDialogOpen(true)
      return true
    }
    const experienceErrors = getExperienceApiFieldErrors(err)
    if (experienceErrors && Object.keys(experienceErrors).length > 0) {
      onExperienceFieldErrors?.(experienceErrors)
      onCaptchaConsumed?.()
      return true
    }
    onError(err, {
      fallback: t('extracted.data.deleteAccountDialog.anUnexpectedErrorOccurred_6615bf1c'),
      displayMessageByCode: {
        POST_TITLE_TOO_LONG: t('shared.postTitleLimit'),
        STRUCTURED_DATA_FIELD_REQUIRED: t('shared.experienceForm.submitInvalid'),
        STRUCTURED_DATA_INVALID: t('shared.experienceForm.submitInvalid'),
        [IMAGE_PLACEMENT_LIMIT_REACHED]: t(IMAGE_PLACEMENT_LIMIT_MESSAGE),
        POST_IMAGES_CHANGED: t('shared.postImageConflict'),
        POST_IMAGE_LIMIT_REACHED: t('shared.postImageLimit'),
        POST_CATEGORY_LIMIT_REACHED: t('shared.postCategoryLimit'),
        ...getPostMarkdownLimitDisplayMessages(t, err),
        ...getContributionLimitDisplayMessages(t, uiLocale, err, 'post'),
      },
      tags: { form: 'post-submit' },
    })
    onCaptchaConsumed?.()
    return true
  }

  const handleUsernameSet = async () => {
    setUsernameDialogOpen(false)
    await handleSubmitPost()
  }

  const handleUsernameClose = () => {
    setUsernameDialogOpen(false)
  }

  return {
    handleSubmitPost,
    handleUsernameClose,
    handleUsernameSet,
    isSaved,
    isSubmitting,
    usernameDialogOpen,
  }
}
