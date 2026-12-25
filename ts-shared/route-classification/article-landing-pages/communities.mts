import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const communitiesLanding = {
  slug: 'communities',
  title: 'shared.articleLanding.communities.title',
  description: 'shared.articleLanding.communities.description',
  sections: [
    {
      heading: 'shared.articleLanding.communities.heading1',
      body: 'shared.articleLanding.communities.body1',
    },
    {
      heading: 'shared.articleLanding.communities.heading2',
      body: 'shared.articleLanding.communities.body2',
    },
    {
      heading: 'shared.articleLanding.communities.heading3',
      body: 'shared.articleLanding.communities.body3',
    },
    {
      heading: 'shared.articleLanding.communities.heading4',
      body: 'shared.articleLanding.communities.body4',
    },
    {
      heading: 'shared.articleLanding.communities.heading5',
      body: 'shared.articleLanding.communities.body5',
    },
    {
      heading: 'shared.articleLanding.communities.heading6',
      body: 'shared.articleLanding.communities.body6',
    },
  ],
  primary: {
    audience: 'member',
    href: '/communities/create',
    label: 'shared.articleLanding.shared.createCommunity',
  },
  secondary: { href: '/communities', label: 'shared.articleLanding.shared.browseCommunities' },
  cards: {
    source: { kind: 'communities' },
    heading: 'shared.articleLanding.cards.popularCommunities',
    viewAll: {
      href: '/communities?sort=members',
      label: 'shared.articleLanding.shared.browseCommunities',
    },
  },
  related: [
    { href: '/explore/podcasts', label: 'shared.articleLanding.podcasts.title' },
    { href: '/explore/learning', label: 'shared.articleLanding.learning.title' },
    { href: '/explore/vouchington', label: 'shared.articleLanding.vouchington.title' },
  ],
} as const satisfies ArticleLandingDefinition
