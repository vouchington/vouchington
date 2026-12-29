import onError from '@/lib/on-error'
import type { useTranslations } from '@/lib/i18n/use-translations'
import {
  readTopicRecommendationFormValues,
  type getRecommendationFormDefaults,
} from './topic-recommendation-form-codecs'

function exampleError(
  t: ReturnType<typeof useTranslations>,
  values: { topic_type: string; example_referral_link: string },
) {
  if (values.topic_type !== 'referral_program' || values.example_referral_link.trim()) return null
  return t(
    'extracted.topicRecommendations.topicRecommendationForm.anExampleReferralLinkIsRequired_4b219499',
  )
}

export function reportMissingExample(
  t: ReturnType<typeof useTranslations>,
  values: { topic_type: string; example_referral_link: string },
) {
  const fallback = exampleError(t, values)
  if (!fallback) return false
  onError(new Error('Validation failed'), { fallback, skipSentry: true })
  return true
}

export function getTopicRecommendationValidationError(
  t: ReturnType<typeof useTranslations>,
  values: ReturnType<typeof readTopicRecommendationFormValues>,
): string | null {
  if (!values.topic_title || !values.topic_slug || !values.markdown) {
    return t(
      'extracted.topicRecommendations.topicRecommendationForm.topicTitleSlugAndRecommendationBody_4bcc3eb8',
    )
  }
  const invalidExample = exampleError(t, values)
  if (invalidExample) return invalidExample
  if (values.topic_type === 'card' && !values.landing_page_urls) {
    return t(
      'extracted.topicRecommendations.topicRecommendationForm.atLeastOneLandingPageUrl_6b275758',
    )
  }
  return null
}

/**
 * True while a field on screen differs from the recommendation being edited, or from blank.
 * A slug nobody typed follows the title, and the form reads it before React redraws it, so it
 * counts only once `slugTyped`.
 */
export function isTopicRecommendationEdited(
  form: HTMLFormElement,
  defaults: ReturnType<typeof getRecommendationFormDefaults>,
  slugTyped: boolean,
) {
  const formData = new FormData(form)
  const values = readTopicRecommendationFormValues(formData)
  return Object.entries(values).some(
    ([name, value]) =>
      (name !== 'topic_slug' || slugTyped) &&
      formData.has(name) &&
      value.trim() !== defaults[name as keyof typeof values].trim(),
  )
}
