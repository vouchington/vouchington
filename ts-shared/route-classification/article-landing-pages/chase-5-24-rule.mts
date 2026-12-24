import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const chase524RuleLanding = {
  slug: 'chase-5-24-rule',
  title: 'shared.articleLanding.chase524Rule.title',
  description: 'shared.articleLanding.chase524Rule.description',
  sections: [
    {
      heading: 'shared.articleLanding.chase524Rule.heading1',
      body: 'shared.articleLanding.chase524Rule.body1',
    },
    {
      heading: 'shared.articleLanding.chase524Rule.heading2',
      body: 'shared.articleLanding.chase524Rule.body2',
    },
    {
      heading: 'shared.articleLanding.chase524Rule.heading3',
      body: 'shared.articleLanding.chase524Rule.body3',
    },
    {
      heading: 'shared.articleLanding.chase524Rule.heading4',
      body: 'shared.articleLanding.chase524Rule.body4',
    },
    {
      heading: 'shared.articleLanding.chase524Rule.heading5',
      body: 'shared.articleLanding.chase524Rule.body5',
    },
    {
      heading: 'shared.articleLanding.chase524Rule.heading6',
      body: 'shared.articleLanding.chase524Rule.body6',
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
      href: '/explore/credit-card-churning',
      label: 'shared.articleLanding.creditCardChurning.title',
    },
    {
      href: '/explore/credit-card-reconsideration',
      label: 'shared.experienceLanding.creditCardReconsideration.title',
    },
  ],
  experienceTemplate: 'credit_card',
} as const satisfies ArticleLandingDefinition
