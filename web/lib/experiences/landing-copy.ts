import type { ExperienceLandingSlug } from '@ts-shared/route-classification'
import type { MessageKey, Translator } from '@ts-shared/ui-messages'

const VERTICAL_KEYS = {
  'credit-cards': {
    title: 'shared.experienceLanding.creditCards.title',
    description: 'shared.experienceLanding.creditCards.description',
    details: 'shared.experienceLanding.creditCards.details',
    outcome: 'shared.experienceLanding.creditCards.outcome',
    example: 'shared.experienceLanding.creditCards.example',
  },
  'bank-accounts': {
    title: 'shared.experienceLanding.bankAccounts.title',
    description: 'shared.experienceLanding.bankAccounts.description',
    details: 'shared.experienceLanding.bankAccounts.details',
    outcome: 'shared.experienceLanding.bankAccounts.outcome',
    example: 'shared.experienceLanding.bankAccounts.example',
  },
  'airline-loyalty': {
    title: 'shared.experienceLanding.airlineLoyalty.title',
    description: 'shared.experienceLanding.airlineLoyalty.description',
    details: 'shared.experienceLanding.airlineLoyalty.details',
    outcome: 'shared.experienceLanding.airlineLoyalty.outcome',
    example: 'shared.experienceLanding.airlineLoyalty.example',
  },
  universities: {
    title: 'shared.experienceLanding.universities.title',
    description: 'shared.experienceLanding.universities.description',
    details: 'shared.experienceLanding.universities.details',
    outcome: 'shared.experienceLanding.universities.outcome',
    example: 'shared.experienceLanding.universities.example',
  },
  employers: {
    title: 'shared.experienceLanding.employers.title',
    description: 'shared.experienceLanding.employers.description',
    details: 'shared.experienceLanding.employers.details',
    outcome: 'shared.experienceLanding.employers.outcome',
    example: 'shared.experienceLanding.employers.example',
  },
  'citizenship-visas': {
    title: 'shared.experienceLanding.citizenshipVisas.title',
    description: 'shared.experienceLanding.citizenshipVisas.description',
    details: 'shared.experienceLanding.citizenshipVisas.details',
    outcome: 'shared.experienceLanding.citizenshipVisas.outcome',
    example: 'shared.experienceLanding.citizenshipVisas.example',
  },
  'property-management': {
    title: 'shared.experienceLanding.propertyManagement.title',
    description: 'shared.experienceLanding.propertyManagement.description',
    details: 'shared.experienceLanding.propertyManagement.details',
    outcome: 'shared.experienceLanding.propertyManagement.outcome',
    example: 'shared.experienceLanding.propertyManagement.example',
  },
} satisfies Record<ExperienceLandingSlug, Record<string, MessageKey>>

export function experienceLandingTitleKey(slug: ExperienceLandingSlug): MessageKey {
  return VERTICAL_KEYS[slug].title
}

export function experienceLandingCopy(slug: ExperienceLandingSlug, t: Translator) {
  const keys = VERTICAL_KEYS[slug]
  return {
    title: t(keys.title),
    description: t(keys.description),
    whatIsExperience: t('shared.experienceLanding.shared.whatIsExperience'),
    whatToShare: t('shared.experienceLanding.shared.whatToShare'),
    details: t(keys.details),
    outcome: t(keys.outcome),
    privacy: t('shared.experienceLanding.shared.privacy'),
    exampleHeading: t('shared.experienceLanding.shared.exampleHeading'),
    example: t(keys.example),
    browse: t('shared.experienceLanding.shared.browse'),
  }
}
