import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const hackerNewsReadersLanding = {
  slug: 'hacker-news-readers',
  title: 'shared.articleLanding.forHackerNewsReaders.title',
  description: 'shared.articleLanding.forHackerNewsReaders.description',
  sections: [
    {
      heading: 'shared.articleLanding.forHackerNewsReaders.heading1',
      body: 'shared.articleLanding.forHackerNewsReaders.body1',
    },
    {
      heading: 'shared.articleLanding.forHackerNewsReaders.heading2',
      body: 'shared.articleLanding.forHackerNewsReaders.body2',
    },
    {
      heading: 'shared.articleLanding.forHackerNewsReaders.heading3',
      body: 'shared.articleLanding.forHackerNewsReaders.body3',
    },
    {
      heading: 'shared.articleLanding.forHackerNewsReaders.heading4',
      body: 'shared.articleLanding.forHackerNewsReaders.body4',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: { href: '/communities', label: 'shared.articleLanding.shared.browseCommunities' },
  related: [
    { href: '/explore/developers', label: 'shared.articleLanding.forDevelopers.title' },
    { href: '/explore/voucha-vs-reddit', label: 'shared.articleLanding.vouchaVsReddit.title' },
  ],
} as const satisfies ArticleLandingDefinition
