import { taggedReviewsHref } from '../article-landing-cards.mts'
import type { ArticleLandingDefinition } from '../article-landing-copy.mts'

export const aiLanding = {
  slug: 'ai',
  title: 'shared.articleLanding.ai.title',
  description: 'shared.articleLanding.ai.description',
  sections: [
    {
      heading: 'shared.articleLanding.ai.heading1',
      body: 'shared.articleLanding.ai.body1',
    },
    {
      heading: 'shared.articleLanding.ai.heading2',
      body: 'shared.articleLanding.ai.body2',
    },
    {
      heading: 'shared.articleLanding.ai.heading3',
      body: 'shared.articleLanding.ai.body3',
    },
    {
      heading: 'shared.articleLanding.ai.heading4',
      body: 'shared.articleLanding.ai.body4',
    },
  ],
  primary: {
    audience: 'member',
    href: '/reviews/create',
    label: 'shared.articleLanding.shared.writeReview',
  },
  secondary: { href: '/reviews', label: 'shared.articleLanding.shared.browseReviews' },
  cards: {
    source: { kind: 'reviews', tag: 'ai' },
    heading: 'shared.articleLanding.cards.newestReviews',
    viewAll: { href: taggedReviewsHref('ai'), label: 'shared.articleLanding.cards.allReviews' },
  },
  related: [
    {
      href: '/explore/software-engineering',
      label: 'shared.articleLanding.softwareEngineering.title',
    },
    {
      href: '/article/chatgpt-vs-claude-vs-gemini',
      label: 'shared.articleLanding.shared.aiChatbotsArticle',
    },
    {
      href: '/article/ai-coding-assistants-compared',
      label: 'shared.articleLanding.shared.aiCodingArticle',
    },
  ],
} as const satisfies ArticleLandingDefinition
