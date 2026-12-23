import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const referralLandingPageLanding = {
  slug: 'referral-landing-page',
  title: 'shared.articleLanding.referralLandingPage.title',
  description: 'shared.articleLanding.referralLandingPage.description',
  sections: [
    {
      heading: 'shared.articleLanding.referralLandingPage.heading1',
      body: 'shared.articleLanding.referralLandingPage.body1',
    },
    {
      heading: 'shared.articleLanding.referralLandingPage.heading2',
      body: 'shared.articleLanding.referralLandingPage.body2',
    },
    {
      heading: 'shared.articleLanding.referralLandingPage.heading3',
      body: 'shared.articleLanding.referralLandingPage.body3',
    },
    {
      heading: 'shared.articleLanding.referralLandingPage.heading4',
      body: 'shared.articleLanding.referralLandingPage.body4',
    },
  ],
  primary: {
    audience: 'member',
    href: '/my/landing-pages',
    label: 'shared.articleLanding.shared.createLandingPage',
  },
  secondary: { href: '/referral-programs', label: 'shared.articleLanding.shared.referralPrograms' },
  related: [
    { href: '/explore/why-voucha', label: 'shared.articleLanding.whyVoucha.title' },
    {
      href: '/explore/community-creators',
      label: 'shared.articleLanding.forCommunityCreators.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
