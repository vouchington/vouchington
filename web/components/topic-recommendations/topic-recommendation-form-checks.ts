import type { useTranslations } from '@/lib/i18n/use-translations'
import {
  readTopicRecommendationFormValues,
  type getRecommendationFormDefaults,
} from './topic-recommendation-form-codecs'

export function getTopicRecommendationValidationError(
  t: ReturnType<typeof useTranslations>,
  values: ReturnType<typeof readTopicRecommendationFormValues>,
): string | null {
  if (!values.topic_title || !values.topic_slug || !values.markdown) {
    return t(
      'extracted.topicRecommendations.topicRecommendationForm.topicTitleSlugAndRecommendationBody_4bcc3eb8',
    )
  }
  if (values.topic_type === 'referral_program' && !values.example_referral_link) {
    return t(
      'extracted.topicRecommendations.topicRecommendationForm.anExampleReferralLinkIsRequired_4b219499',
    )
  }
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
