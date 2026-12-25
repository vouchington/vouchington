import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const creditCardAnnualFeeLanding = {
  slug: 'credit-card-annual-fee',
  title: 'shared.articleLanding.creditCardAnnualFee.title',
  description: 'shared.articleLanding.creditCardAnnualFee.description',
  sections: [
    {
      heading: 'shared.articleLanding.creditCardAnnualFee.heading1',
      body: 'shared.articleLanding.creditCardAnnualFee.body1',
    },
    {
      heading: 'shared.articleLanding.creditCardAnnualFee.heading2',
      body: 'shared.articleLanding.creditCardAnnualFee.body2',
    },
    {
      heading: 'shared.articleLanding.creditCardAnnualFee.heading3',
      body: 'shared.articleLanding.creditCardAnnualFee.body3',
    },
    {
      heading: 'shared.articleLanding.creditCardAnnualFee.heading4',
      body: 'shared.articleLanding.creditCardAnnualFee.body4',
    },
    {
      heading: 'shared.articleLanding.creditCardAnnualFee.heading5',
      body: 'shared.articleLanding.creditCardAnnualFee.body5',
    },
    {
      heading: 'shared.articleLanding.creditCardAnnualFee.heading6',
      body: 'shared.articleLanding.creditCardAnnualFee.body6',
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
    {
      href: '/explore/first-rewards-credit-card',
      label: 'shared.articleLanding.firstRewardsCreditCard.title',
    },
    {
      href: '/explore/credit-card-data-points',
      label: 'shared.experienceLanding.creditCardDataPoints.title',
    },
  ],
  experienceTemplate: 'credit_card',
} as const satisfies ArticleLandingDefinition
