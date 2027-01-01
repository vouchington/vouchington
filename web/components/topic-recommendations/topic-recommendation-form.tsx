'use client'

import { EditRetry } from '@/lib/edit-retry'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import {
  getTopicRecommendationValidationError,
  isTopicRecommendationEdited,
} from './topic-recommendation-form-checks'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import type { TopicRecommendationMutationInput } from '@/lib/api/client/topic-recommendations'
import onError from '@/lib/on-error'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { UsernameRequiredDialog } from '@/components/shared/username-required-dialog'
import { useTopicRecommendationDuplicates } from '@/hooks/use-topic-recommendation-duplicates'
import type { Post } from '@/types/posts'
import {
  buildTopicRecommendationMutationInput,
  recommendationSnapshot,
  readTopicRecommendationFormValues,
} from './topic-recommendation-form-codecs'
import { TopicRecommendationFormFields } from './topic-recommendation-form-fields'
import { TopicRecommendationDuplicateCheck } from './topic-recommendation-duplicate-check'
import { submitTopicRecommendation } from './topic-recommendation-form-submit'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import type { ContributionQuotaError } from '@/lib/api/contribution-limit-message'
import { ContributionQuotaAlert } from '@/components/shared/contribution-limit-alert'

const MIN_TITLE_LENGTH = 3

interface Props {
  recommendation?: Post
  initialType?: 'topic' | 'referral_program' | 'card'
}

export function TopicRecommendationForm({ recommendation, initialType }: Props) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { push, refresh } = useRouter()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const retry = useRef(new EditRetry())
  const [dirty, setDirty] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [usernameDialogOpen, setUsernameDialogOpen] = useState(false)
  const [quotaError, setQuotaError] = useState<ContributionQuotaError | null>(null)
  const [duplicateTitle, setDuplicateTitle] = useState('')
  const [duplicateSlug, setDuplicateSlug] = useState('')
  const pendingPayloadRef = useRef<TopicRecommendationMutationInput | null>(null)
  const slugTypedRef = useRef(false)
  const turnstile = useTurnstileToken('posts.create')

  const isEdit = !!recommendation
  const [snapshot, setSnapshot] = useState(() =>
    recommendationSnapshot(recommendation, false, initialType),
  )
  const { defaults, accepted } = snapshot

  const {
    data: duplicateData,
    isLoading: duplicateLoading,
    isBlocked,
  } = useTopicRecommendationDuplicates({ topicTitle: duplicateTitle, topicSlug: duplicateSlug })

  async function handleSubmit(payload: TopicRecommendationMutationInput) {
    await submitTopicRecommendation(payload, {
      isEdit,
      retry: retry.current,
      saved: buildTopicRecommendationMutationInput(defaults),
      recommendationId: recommendation?.id,
      turnstileToken: turnstile.token,
      t,
      uiLocale,
      onQuotaError: setQuotaError,
      onTurnstileReset: turnstile.reset,
      onIdentityRequired: () => setUsernameDialogOpen(true),
      onNavigate: post => {
        if (post) setSnapshot(recommendationSnapshot(post, true))
        setIsSaved(true)
        push('/topic-recommendations')
        refresh()
      },
      onSetSubmitting: setIsSubmitting,
    })
  }

  function onTitleSlugChange(title: string, slug: string) {
    if (isEdit) return
    setDuplicateTitle(title)
    setDuplicateSlug(slug)
  }

  async function onSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    // The dialog renders inside this form, so its submit bubbles here through the React tree.
    if (isSubmitting || usernameDialogOpen) return
    setQuotaError(null)
    setIsSubmitting(true)

    const formData = new FormData(event.currentTarget)
    const values = readTopicRecommendationFormValues(formData)

    const invalid = getTopicRecommendationValidationError(t, values)
    if (invalid) {
      onError(new Error('Validation failed'), { fallback: invalid, skipSentry: true })
      setIsSubmitting(false)
      return
    }

    const payload = buildTopicRecommendationMutationInput({
      ...values,
      topic_aliases: defaults.topic_aliases,
    })

    pendingPayloadRef.current = payload
    await handleSubmit(payload)
  }

  const submitLabel = isSubmitting
    ? t('extracted.topicRecommendations.topicRecommendationForm.saving_dc85af8f')
    : isEdit
      ? t('extracted.topicRecommendations.topicRecommendationForm.saveRecommendation_30a622bf')
      : t('extracted.topicRecommendations.topicRecommendationForm.submitRecommendation_80e12df9')
  return (
    <form
      onSubmit={onSubmit}
      onChange={event => {
        const field: EventTarget = event.target
        slugTypedRef.current ||= field instanceof HTMLInputElement && field.name === 'topic_slug'
        setDirty(isTopicRecommendationEdited(event.currentTarget, defaults, slugTypedRef.current))
      }}
      className='space-y-6'
    >
      <TopicRecommendationFormFields
        key={accepted ? 'saved' : 'editing'}
        defaults={defaults}
        disabled={isSubmitting}
        onTitleSlugChange={isEdit ? undefined : onTitleSlugChange}
      />

      {!isEdit && (
        <TopicRecommendationDuplicateCheck
          data={duplicateData}
          isLoading={duplicateLoading}
          isBelowMinLength={duplicateTitle.trim().length < MIN_TITLE_LENGTH}
        />
      )}

      <UnsavedChangesGuard dirty={dirty && !isSaved} />
      {!isEdit && <TurnstileField turnstile={turnstile} />}

      {quotaError && <ContributionQuotaAlert quotaError={quotaError} />}

      <div className='flex gap-3'>
        <Button
          type='submit'
          loading={isSubmitting}
          disabled={isSubmitting || (!isEdit && !turnstile.token) || (!isEdit && isBlocked)}
          data-pw='topic-recommendation-form-submit'
        >
          {submitLabel}
        </Button>
        <Button
          data-pw='topic-recommendation-form-cancel'
          disabled={isSubmitting}
          type='button'
          variant='outline'
          onClick={() => push('/topic-recommendations')}
        >
          {t('extracted.topicRecommendations.topicRecommendationForm.cancel_19766ed6')}
        </Button>
      </div>

      <UsernameRequiredDialog
        open={usernameDialogOpen}
        onUsernameSet={() => {
          setUsernameDialogOpen(false)
          const payload = pendingPayloadRef.current
          if (!payload) return
          setIsSubmitting(true)
          void handleSubmit(payload)
        }}
        onClose={() => {
          setUsernameDialogOpen(false)
          pendingPayloadRef.current = null
        }}
      />
    </form>
  )
}
