import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const homeAndFamilyLanding = {
  slug: 'home-and-family',
  title: 'shared.articleLanding.homeAndFamily.title',
  description: 'shared.articleLanding.homeAndFamily.description',
  sections: [
    {
      heading: 'shared.articleLanding.homeAndFamily.heading1',
      body: 'shared.articleLanding.homeAndFamily.body1',
    },
    {
      heading: 'shared.articleLanding.homeAndFamily.heading2',
      body: 'shared.articleLanding.homeAndFamily.body2',
    },
    {
      heading: 'shared.articleLanding.homeAndFamily.heading3',
      body: 'shared.articleLanding.homeAndFamily.body3',
    },
    {
      heading: 'shared.articleLanding.homeAndFamily.heading4',
      body: 'shared.articleLanding.homeAndFamily.body4',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: { href: '/experiences', label: 'shared.experienceLanding.shared.browse' },
  cards: {
    source: { kind: 'experiences' },
    heading: 'shared.experienceLanding.shared.latest',
    viewAll: { href: '/experiences', label: 'shared.experienceLanding.shared.browse' },
  },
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
