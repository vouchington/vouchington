export const EXPERIENCE_GUIDE_SLUGS = [
  'credit-cards',
  'bank-accounts',
  'airline-loyalty',
  'universities',
  'employers',
  'citizenship-visas',
  'property-management',
] as const

type ExperienceGuideSlug = (typeof EXPERIENCE_GUIDE_SLUGS)[number]

// Each search landing page answers one search intent and links to the guide that covers it. They may
// use community terminology such as "data points", so keep them out of guide navigation.
export const EXPERIENCE_SEARCH_LANDING_GUIDES = {
  'credit-card-data-points': 'credit-cards',
  'credit-card-reconsideration': 'credit-cards',
  'bank-bonus-data-points': 'bank-accounts',
  'visa-processing-times': 'citizenship-visas',
} as const satisfies Record<string, ExperienceGuideSlug>

type ExperienceSearchLandingSlug = keyof typeof EXPERIENCE_SEARCH_LANDING_GUIDES

export type ExperienceLandingSlug = ExperienceGuideSlug | ExperienceSearchLandingSlug

const EXPERIENCE_LANDING_SLUGS: readonly ExperienceLandingSlug[] = [
  ...EXPERIENCE_GUIDE_SLUGS,
  ...(Object.keys(EXPERIENCE_SEARCH_LANDING_GUIDES) as ExperienceSearchLandingSlug[]),
]

/** The guide a search landing page links to, or `undefined` when `slug` is itself a guide. */
export function findSearchLandingGuide(
  slug: ExperienceLandingSlug,
): ExperienceGuideSlug | undefined {
  return slug in EXPERIENCE_SEARCH_LANDING_GUIDES
    ? EXPERIENCE_SEARCH_LANDING_GUIDES[slug as ExperienceSearchLandingSlug]
    : undefined
}

export function experienceLandingPath(
  slug: ExperienceLandingSlug,
): `/explore/${ExperienceLandingSlug}` {
  return `/explore/${slug}`
}

export function findExperienceLandingSlug(value: string): ExperienceLandingSlug | undefined {
  return EXPERIENCE_LANDING_SLUGS.find(slug => slug === value)
}

export const EXPERIENCE_LANDING_PATHS: readonly string[] =
  EXPERIENCE_LANDING_SLUGS.map(experienceLandingPath)

export function isExperienceLandingMarkdownPath(pathname: string): boolean {
  const prefix = '/md/explore/'
  if (!pathname.startsWith(prefix)) return false
  try {
    return (
      findExperienceLandingSlug(decodeURIComponent(pathname.slice(prefix.length))) !== undefined
    )
  } catch {
    return false
  }
}
