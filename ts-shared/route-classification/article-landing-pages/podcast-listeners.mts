import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const podcastListenersLanding = {
  slug: 'podcast-listeners',
  title: 'shared.articleLanding.forPodcastListeners.title',
  description: 'shared.articleLanding.forPodcastListeners.description',
  sections: [
    {
      heading: 'shared.articleLanding.forPodcastListeners.heading1',
      body: 'shared.articleLanding.forPodcastListeners.body1',
    },
    {
      heading: 'shared.articleLanding.forPodcastListeners.heading2',
      body: 'shared.articleLanding.forPodcastListeners.body2',
    },
    {
      heading: 'shared.articleLanding.forPodcastListeners.heading3',
      body: 'shared.articleLanding.forPodcastListeners.body3',
    },
    {
      heading: 'shared.articleLanding.forPodcastListeners.heading4',
      body: 'shared.articleLanding.forPodcastListeners.body4',
    },
  ],
  primary: {
    audience: 'signed-out',
    href: '/podcasts',
    label: 'shared.articleLanding.shared.getStarted',
  },
  secondary: { href: '/podcasts', label: 'shared.articleLanding.shared.browsePodcasts' },
  related: [
    {
      href: '/explore/lifelong-learners',
      label: 'shared.articleLanding.forLifelongLearners.title',
    },
    { href: '/explore/curators', label: 'shared.articleLanding.forCurators.title' },
  ],
} as const satisfies ArticleLandingDefinition
