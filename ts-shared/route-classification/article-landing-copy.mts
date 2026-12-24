import type { ArticleLandingSlug } from './article-landings.mts'

interface LandingLink {
  href: string
  label: string
}

/** One landing page. Every string other than `slug`, `href` and `audience` is a catalog key. */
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
}

export function articleLandingCopy(landing: ArticleLandingDefinition, t: (key: string) => string) {
  const translateLink = ({ href, label }: LandingLink) => ({ href, label: t(label) })
  return {
    title: t(landing.title),
    description: t(landing.description),
    sections: landing.sections.map(({ heading, body }) => ({ heading: t(heading), body: t(body) })),
    primary: { ...translateLink(landing.primary), audience: landing.primary.audience },
    secondary: translateLink(landing.secondary),
    relatedHeading: t('shared.articleLanding.shared.related'),
    related: landing.related.map(translateLink),
  }
}
