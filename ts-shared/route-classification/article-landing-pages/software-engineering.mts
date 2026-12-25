import { taggedReviewsHref } from '../article-landing-cards.mts'
import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const softwareEngineeringLanding = {
  slug: 'software-engineering',
  title: 'shared.articleLanding.softwareEngineering.title',
  description: 'shared.articleLanding.softwareEngineering.description',
  sections: [
    {
      heading: 'shared.articleLanding.softwareEngineering.heading1',
      body: 'shared.articleLanding.softwareEngineering.body1',
    },
    {
      heading: 'shared.articleLanding.softwareEngineering.heading2',
      body: 'shared.articleLanding.softwareEngineering.body2',
    },
    {
      heading: 'shared.articleLanding.softwareEngineering.heading3',
      body: 'shared.articleLanding.softwareEngineering.body3',
    },
    {
      heading: 'shared.articleLanding.softwareEngineering.heading4',
      body: 'shared.articleLanding.softwareEngineering.body4',
    },
    {
      heading: 'shared.articleLanding.softwareEngineering.heading5',
      body: 'shared.articleLanding.softwareEngineering.body5',
    },
    {
      heading: 'shared.articleLanding.softwareEngineering.heading6',
      body: 'shared.articleLanding.softwareEngineering.body6',
    },
  ],
  primary: { audience: 'signed-out', href: '/', label: 'shared.articleLanding.shared.getStarted' },
  secondary: {
    href: '/article/api-keys-guide',
    label: 'shared.articleLanding.shared.apiKeysGuide',
  },
  cards: {
    source: { kind: 'reviews', tag: 'software-engineering' },
    heading: 'shared.articleLanding.cards.newestReviews',
    viewAll: {
      href: taggedReviewsHref('software-engineering'),
      label: 'shared.articleLanding.cards.allReviews',
    },
  },
  related: [
    { href: '/explore/ai', label: 'shared.articleLanding.ai.title' },
    { href: '/explore/podcasts', label: 'shared.articleLanding.podcasts.title' },
    { href: '/explore/vouchington', label: 'shared.articleLanding.vouchington.title' },
  ],
} as const satisfies ArticleLandingDefinition
