import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const learningLanding = {
  slug: 'learning',
  title: 'shared.articleLanding.learning.title',
  description: 'shared.articleLanding.learning.description',
  sections: [
    {
      heading: 'shared.articleLanding.learning.heading1',
      body: 'shared.articleLanding.learning.body1',
    },
    {
      heading: 'shared.articleLanding.learning.heading2',
      body: 'shared.articleLanding.learning.body2',
    },
    {
      heading: 'shared.articleLanding.learning.heading3',
      body: 'shared.articleLanding.learning.body3',
    },
    {
      heading: 'shared.articleLanding.learning.heading4',
      body: 'shared.articleLanding.learning.body4',
    },
  ],
  primary: {
    audience: 'signed-out',
    href: '/channels',
    label: 'shared.articleLanding.shared.getStarted',
  },
  secondary: { href: '/channels', label: 'shared.articleLanding.shared.browseChannels' },
  cards: {
    source: { kind: 'channels' },
    heading: 'shared.articleLanding.cards.popularChannels',
    viewAll: { href: '/channels', label: 'shared.articleLanding.shared.browseChannels' },
  },
  related: [
    { href: '/explore/podcasts', label: 'shared.articleLanding.podcasts.title' },
    { href: '/explore/communities', label: 'shared.articleLanding.communities.title' },
  ],
} as const satisfies ArticleLandingDefinition
