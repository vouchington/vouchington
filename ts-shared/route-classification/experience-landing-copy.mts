import {
  experienceLandingPath,
  findSearchLandingGuide,
  type ExperienceLandingSlug,
} from './experience-landings.mts'
import { experienceLandingTitleKey } from './experience-landing-titles.mts'

export const EXPERIENCE_EXPLAINER_PATH = '/article/experiences-explained'

const VERTICAL_KEYS = {
  'credit-card-data-points': {
    description: 'shared.experienceLanding.creditCardDataPoints.description',
    details: 'shared.experienceLanding.creditCardDataPoints.details',
    outcome: 'shared.experienceLanding.creditCardDataPoints.outcome',
    example: 'shared.experienceLanding.creditCardDataPoints.example',
  },
  'credit-card-reconsideration': {
    description: 'shared.experienceLanding.creditCardReconsideration.description',
    details: 'shared.experienceLanding.creditCardReconsideration.details',
    outcome: 'shared.experienceLanding.creditCardReconsideration.outcome',
    example: 'shared.experienceLanding.creditCardReconsideration.example',
  },
  'bank-bonus-data-points': {
    description: 'shared.experienceLanding.bankBonusDataPoints.description',
    details: 'shared.experienceLanding.bankBonusDataPoints.details',
    outcome: 'shared.experienceLanding.bankBonusDataPoints.outcome',
    example: 'shared.experienceLanding.bankBonusDataPoints.example',
  },
  'visa-processing-times': {
    description: 'shared.experienceLanding.visaProcessingTimes.description',
    details: 'shared.experienceLanding.visaProcessingTimes.details',
    outcome: 'shared.experienceLanding.visaProcessingTimes.outcome',
    example: 'shared.experienceLanding.visaProcessingTimes.example',
  },
  'credit-cards': {
    description: 'shared.experienceLanding.creditCards.description',
    details: 'shared.experienceLanding.creditCards.details',
    outcome: 'shared.experienceLanding.creditCards.outcome',
    example: 'shared.experienceLanding.creditCards.example',
  },
  'bank-accounts': {
    description: 'shared.experienceLanding.bankAccounts.description',
    details: 'shared.experienceLanding.bankAccounts.details',
    outcome: 'shared.experienceLanding.bankAccounts.outcome',
    example: 'shared.experienceLanding.bankAccounts.example',
  },
  'airline-loyalty': {
    description: 'shared.experienceLanding.airlineLoyalty.description',
    details: 'shared.experienceLanding.airlineLoyalty.details',
    outcome: 'shared.experienceLanding.airlineLoyalty.outcome',
    example: 'shared.experienceLanding.airlineLoyalty.example',
  },
  universities: {
    description: 'shared.experienceLanding.universities.description',
    details: 'shared.experienceLanding.universities.details',
    outcome: 'shared.experienceLanding.universities.outcome',
    example: 'shared.experienceLanding.universities.example',
  },
  employers: {
    description: 'shared.experienceLanding.employers.description',
    details: 'shared.experienceLanding.employers.details',
    outcome: 'shared.experienceLanding.employers.outcome',
    example: 'shared.experienceLanding.employers.example',
  },
  'citizenship-visas': {
    description: 'shared.experienceLanding.citizenshipVisas.description',
    details: 'shared.experienceLanding.citizenshipVisas.details',
    outcome: 'shared.experienceLanding.citizenshipVisas.outcome',
    example: 'shared.experienceLanding.citizenshipVisas.example',
  },
  'property-management': {
    description: 'shared.experienceLanding.propertyManagement.description',
    details: 'shared.experienceLanding.propertyManagement.details',
    outcome: 'shared.experienceLanding.propertyManagement.outcome',
    example: 'shared.experienceLanding.propertyManagement.example',
  },
} satisfies Record<ExperienceLandingSlug, Record<string, string>>

export function experienceCreateHref(template: string): string {
  return `/experiences/create?${new URLSearchParams({ template }).toString()}`
}

export function experienceLandingCopy(slug: ExperienceLandingSlug, t: (key: string) => string) {
  const keys = VERTICAL_KEYS[slug]
  const guide = findSearchLandingGuide(slug)
  return {
    guideSlug: guide ?? slug,
    guideLink: guide && {
      href: experienceLandingPath(guide),
      label: t(experienceLandingTitleKey(guide)),
    },
    share: t('shared.experienceLanding.shared.share'),
    title: t(experienceLandingTitleKey(slug)),
    description: t(keys.description),
    whatIsExperience: t('shared.experienceLanding.shared.whatIsExperience'),
    explainerTitle: t('shared.experienceLanding.shared.explainerTitle'),
    whatToShare: t('shared.experienceLanding.shared.whatToShare'),
    details: t(keys.details),
    outcome: t(keys.outcome),
    privacy: t('shared.experienceLanding.shared.privacy'),
    exampleHeading: t('shared.experienceLanding.shared.exampleHeading'),
    example: t(keys.example),
    browse: t('shared.experienceLanding.shared.browse'),
  }
}
