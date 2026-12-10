export const EXPERIENCE_LANDING_SLUGS = [
  'credit-cards',
  'bank-accounts',
  'airline-loyalty',
  'universities',
  'employers',
  'citizenship-visas',
  'property-management',
] as const

export type ExperienceLandingSlug = (typeof EXPERIENCE_LANDING_SLUGS)[number]

export function experienceLandingPath(
  slug: ExperienceLandingSlug,
): `/experiences/${ExperienceLandingSlug}` {
  return `/experiences/${slug}`
}

export function findExperienceLandingSlug(value: string): ExperienceLandingSlug | undefined {
  return EXPERIENCE_LANDING_SLUGS.find(slug => slug === value)
}

export const EXPERIENCE_LANDING_PATHS: readonly string[] =
  EXPERIENCE_LANDING_SLUGS.map(experienceLandingPath)

const MARKDOWN_PATHS: ReadonlySet<string> = new Set(
  EXPERIENCE_LANDING_PATHS.map(path => `/md${path}`),
)

export function isExperienceLandingMarkdownPath(pathname: string): boolean {
  return MARKDOWN_PATHS.has(pathname)
}
