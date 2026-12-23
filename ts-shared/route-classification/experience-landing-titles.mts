import type { ExperienceLandingSlug } from './experience-landings.mts'

const TITLE_KEYS = {
  'credit-card-data-points': 'shared.experienceLanding.creditCardDataPoints.title',
  'credit-card-reconsideration': 'shared.experienceLanding.creditCardReconsideration.title',
  'bank-bonus-data-points': 'shared.experienceLanding.bankBonusDataPoints.title',
  'visa-processing-times': 'shared.experienceLanding.visaProcessingTimes.title',
  'credit-cards': 'shared.experienceLanding.creditCards.title',
  'bank-accounts': 'shared.experienceLanding.bankAccounts.title',
  'airline-loyalty': 'shared.experienceLanding.airlineLoyalty.title',
  universities: 'shared.experienceLanding.universities.title',
  employers: 'shared.experienceLanding.employers.title',
  'citizenship-visas': 'shared.experienceLanding.citizenshipVisas.title',
  'property-management': 'shared.experienceLanding.propertyManagement.title',
} as const satisfies Record<ExperienceLandingSlug, string>

export function experienceLandingTitleKey(slug: ExperienceLandingSlug) {
  return TITLE_KEYS[slug]
}
