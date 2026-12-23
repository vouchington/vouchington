import { ARTICLE_LANDING_SLUGS, articleLandingPath } from './article-landings.mts'
import { EXPERIENCE_LANDING_PATHS } from './experience-landings.mts'

/** Every public `/explore/<term>` page. Each has a `/md/explore/<term>` version. */
export const LANDING_PATHS: readonly string[] = [
  ...EXPERIENCE_LANDING_PATHS,
  ...ARTICLE_LANDING_SLUGS.map(articleLandingPath),
]

export function isLandingMarkdownPath(pathname: string): boolean {
  if (!pathname.startsWith('/md/explore/')) return false
  try {
    return LANDING_PATHS.includes(decodeURIComponent(pathname.slice('/md'.length)))
  } catch {
    return false
  }
}
