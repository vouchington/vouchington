import type { ArticleLandingCardSource } from './article-landing-cards.mts'
import type { ArticleLandingSlug } from './article-landings.mts'

interface LandingLink {
  href: string
  label: string
}

/**
 * One landing page. Every string is a catalog key, except `slug`, `href`, `audience`,
 * `experienceTemplate` and the card `source`.
 */
export interface ArticleLandingDefinition {
  slug: ArticleLandingSlug
  title: string
  description: string
  sections: readonly { heading: string; body: string }[]
  /** `signed-out` is a sign-up button, hidden from members. `member` needs an account to open. */
  primary: LandingLink & { audience: 'signed-out' | 'member' }
  secondary: LandingLink
  related: readonly LandingLink[]
  /** The template of the public experiences that match this page, when one does. */
  experienceTemplate?: 'credit_card'
  /** Popular or new items shown below the guide. `viewAll` opens the full list. */
  cards?: { source: ArticleLandingCardSource; heading: string; viewAll: LandingLink }
}

export function articleLandingCopy(landing: ArticleLandingDefinition, t: (key: string) => string) {
  const translateLink = ({ href, label }: LandingLink) => ({ href, label: t(label) })
  return {
    title: t(landing.title),
    description: t(landing.description),
    sections: landing.sections.map(({ heading, body }) => ({ heading: t(heading), body: t(body) })),
    primary: { ...translateLink(landing.primary), audience: landing.primary.audience },
    secondary: translateLink(landing.secondary),
    cards: landing.cards && {
      heading: t(landing.cards.heading),
      viewAll: translateLink(landing.cards.viewAll),
    },
    relatedHeading: t('shared.articleLanding.shared.related'),
    related: landing.related.map(translateLink),
  }
}
