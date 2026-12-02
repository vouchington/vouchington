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
      onSuccess('Recommendation updated')
    } else {
      await createTopicRecommendation({
        ...payload,
        cf_turnstile_response: turnstileToken ?? undefined,
      })
      onSuccess('Recommendation submitted')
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
            ? `A topic already exists for "${data.topic_name}". Check the topic list.`
            : 'This topic already exists.',
        })
        onSetSubmitting(false)
        return
      }
      if (!isEdit && err instanceof ApiError && err.code === 'DUPLICATE_RECOMMENDATION') {
        onTurnstileReset()
        onError(err, {
          fallback:
            'A pending recommendation already exists for this topic. Find it and Support it instead.',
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
      onError(err, { fallback: 'Failed to save recommendation' })
      onSetSubmitting(false)
      return
    }
    onError(new Error('Navigation failed'), {
      fallback: 'Recommendation saved, but navigation failed. Please refresh.',
      skipSentry: true,
    })
    onSetSubmitting(false)
  }
}
