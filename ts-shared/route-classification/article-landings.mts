export const EXPLORE_INDEX_PATH = '/explore'

/**
 * Topic landing pages. Each has its own copy in `article-landing-pages/`.
 * Name a page after its topic, never after its audience.
 */
export const ARTICLE_LANDING_SLUGS = [
  'vouchington',
  'communities',
  'referral-links',
  'software-engineering',
  'ai',
  'podcasts',
  'learning',
  'home-and-family',
  'credit-card-churning',
  'chase-5-24-rule',
  'first-rewards-credit-card',
  'credit-card-annual-fee',
] as const

export type ArticleLandingSlug = (typeof ARTICLE_LANDING_SLUGS)[number]

export function articleLandingPath(slug: ArticleLandingSlug): `/explore/${ArticleLandingSlug}` {
  return `/explore/${slug}`
}
