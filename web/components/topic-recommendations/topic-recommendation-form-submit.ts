'use client'

import {
  createTopicRecommendation,
  updateTopicRecommendation,
  type TopicRecommendationMutationInput,
} from '@/lib/api/client/topic-recommendations'
import { ApiError } from '@vouchington/api-client'
import onError, { onSuccess } from '@/lib/on-error'
import {
  readContributionQuotaError,
  type ContributionQuotaError,
} from '@/lib/api/contribution-limit-message'
import { getPostMarkdownLimitDisplayMessages } from '@/lib/api/post-markdown-limit-message'
import type { useTranslations } from '@/lib/i18n/use-translations'

interface SubmitCallbacks {
  isEdit: boolean
  recommendationId?: string
  turnstileToken: string | null
  t: ReturnType<typeof useTranslations>
  uiLocale: string
  onQuotaError?: (error: ContributionQuotaError) => void
  onTurnstileReset: () => void
  onIdentityRequired: () => void
  onNavigate: () => void
  onSetSubmitting: (v: boolean) => void
}

export async function submitTopicRecommendation(
  payload: TopicRecommendationMutationInput,
  {
    isEdit,
    recommendationId,
    turnstileToken,
    t,
    uiLocale,
    onQuotaError,
    onTurnstileReset,
    onIdentityRequired,
    onNavigate,
    onSetSubmitting,
  }: SubmitCallbacks,
): Promise<void> {
  let apiSuccess = false
  try {
    if (isEdit) {
      if (!recommendationId) throw new Error('Cannot update a recommendation without an id')
      await updateTopicRecommendation(recommendationId, payload)
      onSuccess(t('extracted.actions.recommendationUpdated_6c93879a'))
    } else {
      await createTopicRecommendation({
        ...payload,
        cf_turnstile_response: turnstileToken ?? undefined,
      })
      onSuccess(t('extracted.actions.recommendationSubmitted_7dcfa715'))
    }
    apiSuccess = true
    onNavigate()
  } catch (err) {
    if (!apiSuccess) {
      if (!isEdit && err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        onIdentityRequired()
        onSetSubmitting(false)
        return
      }
      if (!isEdit && err instanceof ApiError && err.code === 'DUPLICATE_TOPIC') {
        const data = err.data as { topic_name?: string } | null
        onTurnstileReset()
        onError(err, {
          fallback: data?.topic_name
            ? t('extracted.actions.aTopicAlreadyExistsForName_af1c905b', { name: data.topic_name })
            : t(
                'extracted.topicRecommendations.topicRecommendationDuplicateCheck.thisTopicAlreadyExists_d0f43d68',
              ),
        })
        onSetSubmitting(false)
        return
      }
      if (!isEdit && err instanceof ApiError && err.code === 'DUPLICATE_RECOMMENDATION') {
        onTurnstileReset()
        onError(err, {
          fallback: t('extracted.actions.aPendingRecommendationAlreadyExistsFor_a19bc86f'),
        })
        onSetSubmitting(false)
        return
      }
      if (!isEdit) onTurnstileReset()
      const quota = readContributionQuotaError(t, uiLocale, err, 'post')
      if (quota && onQuotaError) {
        onQuotaError(quota)
        onSetSubmitting(false)
        return
      }
      onError(err, {
        fallback: t('extracted.actions.failedToSaveRecommendation_7564c32f'),
        displayMessageByCode: getPostMarkdownLimitDisplayMessages(t, err),
      })
      onSetSubmitting(false)
      return
    }
    onError(new Error('Navigation failed'), {
      fallback: t('extracted.actions.recommendationSavedButNavigationFailedPlease_e6fe9baa'),
      skipSentry: true,
    })
    onSetSubmitting(false)
  }
}
