import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const curatorsLanding = {
  slug: 'curators',
  title: 'shared.articleLanding.forCurators.title',
  description: 'shared.articleLanding.forCurators.description',
  sections: [
    {
      heading: 'shared.articleLanding.forCurators.heading1',
      body: 'shared.articleLanding.forCurators.body1',
    },
    {
      heading: 'shared.articleLanding.forCurators.heading2',
      body: 'shared.articleLanding.forCurators.body2',
    },
    {
      heading: 'shared.articleLanding.forCurators.heading3',
      body: 'shared.articleLanding.forCurators.body3',
    },
    {
      heading: 'shared.articleLanding.forCurators.heading4',
      body: 'shared.articleLanding.forCurators.body4',
    },
  ],
  primary: {
    audience: 'member',
    href: '/communities/create',
    label: 'shared.articleLanding.shared.createCommunity',
  },
  secondary: { href: '/communities', label: 'shared.articleLanding.shared.browseCommunities' },
  related: [
    {
      href: '/explore/community-creators',
      label: 'shared.articleLanding.forCommunityCreators.title',
    },
    {
      href: '/explore/lifelong-learners',
      label: 'shared.articleLanding.forLifelongLearners.title',
    },
  ],
} as const satisfies ArticleLandingDefinition
