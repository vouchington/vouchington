import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const familiesLanding = {
  slug: 'families',
  title: 'shared.articleLanding.forFamilies.title',
  description: 'shared.articleLanding.forFamilies.description',
  sections: [
    {
      heading: 'shared.articleLanding.forFamilies.heading1',
      body: 'shared.articleLanding.forFamilies.body1',
    },
    {
      heading: 'shared.articleLanding.forFamilies.heading2',
      body: 'shared.articleLanding.forFamilies.body2',
    },
    {
      heading: 'shared.articleLanding.forFamilies.heading3',
      body: 'shared.articleLanding.forFamilies.body3',
    },
    {
      heading: 'shared.articleLanding.forFamilies.heading4',
      body: 'shared.articleLanding.forFamilies.body4',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: { href: '/experiences', label: 'shared.experienceLanding.shared.browse' },
  related: [
    { href: '/explore/credit-cards', label: 'shared.experienceLanding.creditCards.title' },
    {
      href: '/explore/first-rewards-credit-card',
      label: 'shared.articleLanding.firstRewardsCreditCard.title',
    },
    {
      href: '/explore/credit-card-annual-fee',
      label: 'shared.articleLanding.creditCardAnnualFee.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
