import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const firstRewardsCreditCardLanding = {
  slug: 'first-rewards-credit-card',
  title: 'shared.articleLanding.firstRewardsCreditCard.title',
  description: 'shared.articleLanding.firstRewardsCreditCard.description',
  sections: [
    {
      heading: 'shared.articleLanding.firstRewardsCreditCard.heading1',
      body: 'shared.articleLanding.firstRewardsCreditCard.body1',
    },
    {
      heading: 'shared.articleLanding.firstRewardsCreditCard.heading2',
      body: 'shared.articleLanding.firstRewardsCreditCard.body2',
    },
    {
      heading: 'shared.articleLanding.firstRewardsCreditCard.heading3',
      body: 'shared.articleLanding.firstRewardsCreditCard.body3',
    },
    {
      heading: 'shared.articleLanding.firstRewardsCreditCard.heading4',
      body: 'shared.articleLanding.firstRewardsCreditCard.body4',
    },
    {
      heading: 'shared.articleLanding.firstRewardsCreditCard.heading5',
      body: 'shared.articleLanding.firstRewardsCreditCard.body5',
    },
    {
      heading: 'shared.articleLanding.firstRewardsCreditCard.heading6',
      body: 'shared.articleLanding.firstRewardsCreditCard.body6',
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
      href: '/explore/credit-card-annual-fee',
      label: 'shared.articleLanding.creditCardAnnualFee.title',
    },
    { href: '/explore/chase-5-24-rule', label: 'shared.articleLanding.chase524Rule.title' },
  ],
  experienceTemplate: 'credit_card',
} as const satisfies ArticleLandingDefinition
