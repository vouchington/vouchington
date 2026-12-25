/** What the cards below a topic page's guide show. A tag that no topic or post has used shows no cards. */
export type ArticleLandingCardSource =
  | { kind: 'reviews'; tag: string }
  | { kind: 'experiences' }
  | { kind: 'podcasts' }
  | { kind: 'channels' }
  | { kind: 'communities' }
  | { kind: 'referral_programs' }

export const ARTICLE_LANDING_CARD_LIMIT = 3

/** The newest public posts with this tag or type. */
export function landingPostsQuery(
  source: { kind: 'reviews'; tag: string } | { kind: 'experiences' },
) {
  return source.kind === 'reviews'
    ? { q: `#${source.tag}`, post_types: 'review' }
    : { post_types: 'experience' }
}

export function taggedReviewsHref(tag: string): string {
  return `/reviews?${new URLSearchParams({ q: `#${tag}` }).toString()}`
}
