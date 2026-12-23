/** Landing pages that replaced an article. Each has its own copy in `article-landing-pages/`. */
export const ARTICLE_LANDING_SLUGS = [
  'community-creators',
  'curators',
  'families',
  'lifelong-learners',
  'podcast-listeners',
  'developers',
  'hacker-news-readers',
  'why-voucha',
  'voucha-vs-reddit',
  'referral-landing-page',
  'credit-card-churning',
  'chase-5-24-rule',
  'first-rewards-credit-card',
  'credit-card-annual-fee',
] as const

export type ArticleLandingSlug = (typeof ARTICLE_LANDING_SLUGS)[number]

export function articleLandingPath(slug: ArticleLandingSlug): `/explore/${ArticleLandingSlug}` {
  return `/explore/${slug}`
}
