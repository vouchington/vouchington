import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const communityCreatorsLanding = {
  slug: 'community-creators',
  title: 'shared.articleLanding.forCommunityCreators.title',
  description: 'shared.articleLanding.forCommunityCreators.description',
  sections: [
    {
      heading: 'shared.articleLanding.forCommunityCreators.heading1',
      body: 'shared.articleLanding.forCommunityCreators.body1',
    },
    {
      heading: 'shared.articleLanding.forCommunityCreators.heading2',
      body: 'shared.articleLanding.forCommunityCreators.body2',
    },
    {
      heading: 'shared.articleLanding.forCommunityCreators.heading3',
      body: 'shared.articleLanding.forCommunityCreators.body3',
    },
    {
      heading: 'shared.articleLanding.forCommunityCreators.heading4',
      body: 'shared.articleLanding.forCommunityCreators.body4',
    },
  ],
  primary: {
    audience: 'member',
    href: '/communities/create',
    label: 'shared.articleLanding.shared.createCommunity',
  },
  secondary: { href: '/communities', label: 'shared.articleLanding.shared.browseCommunities' },
  related: [
    { href: '/explore/curators', label: 'shared.articleLanding.forCurators.title' },
    {
      href: '/explore/podcast-listeners',
      label: 'shared.articleLanding.forPodcastListeners.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
