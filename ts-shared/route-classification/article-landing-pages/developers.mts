import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const developersLanding = {
  slug: 'developers',
  title: 'shared.articleLanding.forDevelopers.title',
  description: 'shared.articleLanding.forDevelopers.description',
  sections: [
    {
      heading: 'shared.articleLanding.forDevelopers.heading1',
      body: 'shared.articleLanding.forDevelopers.body1',
    },
    {
      heading: 'shared.articleLanding.forDevelopers.heading2',
      body: 'shared.articleLanding.forDevelopers.body2',
    },
    {
      heading: 'shared.articleLanding.forDevelopers.heading3',
      body: 'shared.articleLanding.forDevelopers.body3',
    },
    {
      heading: 'shared.articleLanding.forDevelopers.heading4',
      body: 'shared.articleLanding.forDevelopers.body4',
    },
  ],
  primary: {
    audience: 'signed-out',
    href: '/my/api-keys',
    label: 'shared.articleLanding.shared.getStarted',
  },
  secondary: {
    href: '/article/api-keys-guide',
    label: 'shared.articleLanding.shared.apiKeysGuide',
  },
  related: [
    {
      href: '/explore/hacker-news-readers',
      label: 'shared.articleLanding.forHackerNewsReaders.title',
    },
    { href: '/explore/why-voucha', label: 'shared.articleLanding.whyVoucha.title' },
  ],
} as const satisfies ArticleLandingDefinition
