import { CREDIT_CARD_DATA_POINTS_SLUG, type ExperienceLandingSlug } from './experience-landings.mts'

const TITLE_KEYS = {
  [CREDIT_CARD_DATA_POINTS_SLUG]: 'shared.experienceLanding.creditCardDataPoints.title',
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
