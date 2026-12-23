import { ARTICLE_LANDING_SLUGS, articleLandingPath } from './article-landings.mts'
import { EXPERIENCE_LANDING_PATHS } from './experience-landings.mts'
import { EXPLORE_INDEX_PATH } from './explore-index.mts'

/** The `/explore` index and every public `/explore/<term>` page. Each has a `/md` version. */
export const LANDING_PATHS: readonly string[] = [
  EXPLORE_INDEX_PATH,
  ...EXPERIENCE_LANDING_PATHS,
  ...ARTICLE_LANDING_SLUGS.map(articleLandingPath),
]

export function isLandingMarkdownPath(pathname: string): boolean {
  if (!pathname.startsWith(`/md${EXPLORE_INDEX_PATH}`)) return false
  try {
    return LANDING_PATHS.includes(decodeURIComponent(pathname.slice('/md'.length)))
  } catch {
    return false
  }
}
