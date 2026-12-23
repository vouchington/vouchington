import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const lifelongLearnersLanding = {
  slug: 'lifelong-learners',
  title: 'shared.articleLanding.forLifelongLearners.title',
  description: 'shared.articleLanding.forLifelongLearners.description',
  sections: [
    {
      heading: 'shared.articleLanding.forLifelongLearners.heading1',
      body: 'shared.articleLanding.forLifelongLearners.body1',
    },
    {
      heading: 'shared.articleLanding.forLifelongLearners.heading2',
      body: 'shared.articleLanding.forLifelongLearners.body2',
    },
    {
      heading: 'shared.articleLanding.forLifelongLearners.heading3',
      body: 'shared.articleLanding.forLifelongLearners.body3',
    },
    {
      heading: 'shared.articleLanding.forLifelongLearners.heading4',
      body: 'shared.articleLanding.forLifelongLearners.body4',
    },
  ],
  primary: {
    audience: 'signed-out',
    href: '/channels',
    label: 'shared.articleLanding.shared.getStarted',
  },
  secondary: { href: '/channels', label: 'shared.articleLanding.shared.browseChannels' },
  related: [
    {
      href: '/explore/podcast-listeners',
      label: 'shared.articleLanding.forPodcastListeners.title',
    },
    { href: '/explore/curators', label: 'shared.articleLanding.forCurators.title' },
  ],
} as const satisfies ArticleLandingDefinition
