import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const vouchingtonLanding = {
  slug: 'vouchington',
  title: 'shared.articleLanding.vouchington.title',
  description: 'shared.articleLanding.vouchington.description',
  sections: [
    {
      heading: 'shared.articleLanding.vouchington.heading1',
      body: 'shared.articleLanding.vouchington.body1',
    },
    {
      heading: 'shared.articleLanding.vouchington.heading2',
      body: 'shared.articleLanding.vouchington.body2',
    },
    {
      heading: 'shared.articleLanding.vouchington.heading3',
      body: 'shared.articleLanding.vouchington.body3',
    },
    {
      heading: 'shared.articleLanding.vouchington.heading4',
      body: 'shared.articleLanding.vouchington.body4',
    },
    {
      heading: 'shared.articleLanding.vouchington.heading5',
      body: 'shared.articleLanding.vouchington.body5',
    },
    {
      heading: 'shared.articleLanding.vouchington.heading6',
      body: 'shared.articleLanding.vouchington.body6',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: {
    href: '/article/how-vouchington-makes-money',
    label: 'shared.articleLanding.shared.howVouchingtonMakesMoney',
  },
  related: [
    { href: '/explore/communities', label: 'shared.articleLanding.communities.title' },
    { href: '/explore/referral-links', label: 'shared.articleLanding.referralLinks.title' },
    {
      href: '/explore/software-engineering',
      label: 'shared.articleLanding.softwareEngineering.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
