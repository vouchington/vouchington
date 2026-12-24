import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const referralLinksLanding = {
  slug: 'referral-links',
  title: 'shared.articleLanding.referralLinks.title',
  description: 'shared.articleLanding.referralLinks.description',
  sections: [
    {
      heading: 'shared.articleLanding.referralLinks.heading1',
      body: 'shared.articleLanding.referralLinks.body1',
    },
    {
      heading: 'shared.articleLanding.referralLinks.heading2',
      body: 'shared.articleLanding.referralLinks.body2',
    },
    {
      heading: 'shared.articleLanding.referralLinks.heading3',
      body: 'shared.articleLanding.referralLinks.body3',
    },
    {
      heading: 'shared.articleLanding.referralLinks.heading4',
      body: 'shared.articleLanding.referralLinks.body4',
    },
  ],
  primary: {
    audience: 'member',
    href: '/my/landing-pages',
    label: 'shared.articleLanding.shared.createLandingPage',
  },
  secondary: { href: '/referral-programs', label: 'shared.articleLanding.shared.referralPrograms' },
  cards: {
    source: { kind: 'referral_programs' },
    heading: 'shared.articleLanding.cards.topReferralPrograms',
    viewAll: { href: '/referral-programs', label: 'shared.articleLanding.shared.referralPrograms' },
  },
  related: [
    { href: '/explore/communities', label: 'shared.articleLanding.communities.title' },
    { href: '/explore/credit-cards', label: 'shared.experienceLanding.creditCards.title' },
    { href: '/explore/vouchington', label: 'shared.articleLanding.vouchington.title' },
  ],
} as const satisfies ArticleLandingDefinition
