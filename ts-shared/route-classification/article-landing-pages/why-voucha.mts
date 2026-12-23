import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const whyVouchaLanding = {
  slug: 'why-voucha',
  title: 'shared.articleLanding.whyVoucha.title',
  description: 'shared.articleLanding.whyVoucha.description',
  sections: [
    {
      heading: 'shared.articleLanding.whyVoucha.heading1',
      body: 'shared.articleLanding.whyVoucha.body1',
    },
    {
      heading: 'shared.articleLanding.whyVoucha.heading2',
      body: 'shared.articleLanding.whyVoucha.body2',
    },
    {
      heading: 'shared.articleLanding.whyVoucha.heading3',
      body: 'shared.articleLanding.whyVoucha.body3',
    },
    {
      heading: 'shared.articleLanding.whyVoucha.heading4',
      body: 'shared.articleLanding.whyVoucha.body4',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: {
    href: '/article/how-voucha-makes-money',
    label: 'shared.articleLanding.shared.howVouchaMakesMoney',
  },
  related: [
    { href: '/explore/voucha-vs-reddit', label: 'shared.articleLanding.vouchaVsReddit.title' },
    {
      href: '/explore/referral-landing-page',
      label: 'shared.articleLanding.referralLandingPage.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
