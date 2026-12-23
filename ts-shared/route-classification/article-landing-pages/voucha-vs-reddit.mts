import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const vouchaVsRedditLanding = {
  slug: 'voucha-vs-reddit',
  title: 'shared.articleLanding.vouchaVsReddit.title',
  description: 'shared.articleLanding.vouchaVsReddit.description',
  sections: [
    {
      heading: 'shared.articleLanding.vouchaVsReddit.heading1',
      body: 'shared.articleLanding.vouchaVsReddit.body1',
    },
    {
      heading: 'shared.articleLanding.vouchaVsReddit.heading2',
      body: 'shared.articleLanding.vouchaVsReddit.body2',
    },
    {
      heading: 'shared.articleLanding.vouchaVsReddit.heading3',
      body: 'shared.articleLanding.vouchaVsReddit.body3',
    },
    {
      heading: 'shared.articleLanding.vouchaVsReddit.heading4',
      body: 'shared.articleLanding.vouchaVsReddit.body4',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: { href: '/communities', label: 'shared.articleLanding.shared.browseCommunities' },
  related: [
    { href: '/explore/why-voucha', label: 'shared.articleLanding.whyVoucha.title' },
    {
      href: '/explore/hacker-news-readers',
      label: 'shared.articleLanding.forHackerNewsReaders.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
