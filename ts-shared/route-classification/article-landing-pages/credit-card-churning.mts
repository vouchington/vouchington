import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const creditCardChurningLanding = {
  slug: 'credit-card-churning',
  title: 'shared.articleLanding.creditCardChurning.title',
  description: 'shared.articleLanding.creditCardChurning.description',
  sections: [
    {
      heading: 'shared.articleLanding.creditCardChurning.heading1',
      body: 'shared.articleLanding.creditCardChurning.body1',
    },
    {
      heading: 'shared.articleLanding.creditCardChurning.heading2',
      body: 'shared.articleLanding.creditCardChurning.body2',
    },
    {
      heading: 'shared.articleLanding.creditCardChurning.heading3',
      body: 'shared.articleLanding.creditCardChurning.body3',
    },
    {
      heading: 'shared.articleLanding.creditCardChurning.heading4',
      body: 'shared.articleLanding.creditCardChurning.body4',
    },
    {
      heading: 'shared.articleLanding.creditCardChurning.heading5',
      body: 'shared.articleLanding.creditCardChurning.body5',
    },
    {
      heading: 'shared.articleLanding.creditCardChurning.heading6',
      body: 'shared.articleLanding.creditCardChurning.body6',
    },
  ],
  primary: {
    audience: 'member',
    href: '/experiences/create?template=credit_card',
    label: 'shared.experienceLanding.shared.share',
  },
  secondary: { href: '/experiences', label: 'shared.experienceLanding.shared.browse' },
  related: [
    { href: '/explore/credit-cards', label: 'shared.experienceLanding.creditCards.title' },
    { href: '/explore/chase-5-24-rule', label: 'shared.articleLanding.chase524Rule.title' },
    {
      href: '/explore/credit-card-annual-fee',
      label: 'shared.articleLanding.creditCardAnnualFee.title',
    },
    {
      href: '/explore/bank-bonus-data-points',
      label: 'shared.experienceLanding.bankBonusDataPoints.title',
    },
  ],
  experienceTemplate: 'credit_card',
} as const satisfies ArticleLandingDefinition
