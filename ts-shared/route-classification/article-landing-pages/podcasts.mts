import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const podcastsLanding = {
  slug: 'podcasts',
  title: 'shared.articleLanding.podcasts.title',
  description: 'shared.articleLanding.podcasts.description',
  sections: [
    {
      heading: 'shared.articleLanding.podcasts.heading1',
      body: 'shared.articleLanding.podcasts.body1',
    },
    {
      heading: 'shared.articleLanding.podcasts.heading2',
      body: 'shared.articleLanding.podcasts.body2',
    },
    {
      heading: 'shared.articleLanding.podcasts.heading3',
      body: 'shared.articleLanding.podcasts.body3',
    },
    {
      heading: 'shared.articleLanding.podcasts.heading4',
      body: 'shared.articleLanding.podcasts.body4',
    },
  ],
  primary: {
    audience: 'signed-out',
    href: '/podcasts',
    label: 'shared.articleLanding.shared.getStarted',
  },
  secondary: { href: '/podcasts', label: 'shared.articleLanding.shared.browsePodcasts' },
  cards: {
    source: { kind: 'podcasts' },
    heading: 'shared.articleLanding.cards.popularPodcasts',
    viewAll: { href: '/podcasts', label: 'shared.articleLanding.shared.browsePodcasts' },
  },
  related: [
    { href: '/explore/learning', label: 'shared.articleLanding.learning.title' },
    { href: '/explore/communities', label: 'shared.articleLanding.communities.title' },
  ],
} as const satisfies ArticleLandingDefinition
