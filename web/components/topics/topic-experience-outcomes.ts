import type { useTranslations } from '@/lib/i18n/use-translations'

export function topicExperienceOutcomeLabel(
  outcome: string | null,
  t: ReturnType<typeof useTranslations>,
) {
  if (outcome === null) return t('shared.topicExperiences.freeForm')
  switch (outcome) {
    case 'approved':
      return t('shared.experienceTemplate.approved')
    case 'denied':
      return t('shared.experienceTemplate.denied')
    case 'pending':
      return t('shared.experienceTemplate.pending')
    case 'counter_offer':
      return t('shared.experienceTemplate.counter_offer')
    case 'retention_offer':
      return t('shared.experienceTemplate.retention_offer')
    case 'sign_up_bonus':
      return t('shared.experienceTemplate.sign_up_bonus')
    case 'offer':
      return t('shared.experienceTemplate.offer')
    case 'waitlisted':
      return t('shared.experienceTemplate.waitlisted')
    case 'completed':
      return t('shared.experienceTemplate.completed')
    default:
      return t('shared.topicExperiences.freeForm')
  }
}

const outcomeColors: ReadonlyMap<string, string> = new Map([
  ['approved', 'bg-green-600 dark:bg-green-400'],
  ['denied', 'bg-red-600 dark:bg-red-400'],
  ['pending', 'bg-amber-600 dark:bg-amber-400'],
  ['counter_offer', 'bg-orange-600 dark:bg-orange-400'],
  ['retention_offer', 'bg-indigo-600 dark:bg-indigo-400'],
  ['sign_up_bonus', 'bg-purple-600 dark:bg-purple-400'],
  ['offer', 'bg-blue-600 dark:bg-blue-400'],
  ['waitlisted', 'bg-pink-600 dark:bg-pink-400'],
  ['completed', 'bg-teal-600 dark:bg-teal-400'],
])

export function topicExperienceOutcomeColor(outcome: string | null) {
  return (outcome && outcomeColors.get(outcome)) || 'bg-gray-500 dark:bg-gray-400'
}
