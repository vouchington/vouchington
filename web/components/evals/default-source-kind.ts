import type { Suite } from '@/types/evals'

/** The first choice of the source picker for this kind of set. */
export function defaultSourceKind(grader: Suite['grader_kind']) {
  if (grader === 'story_post') return 'story'
  return grader === 'story_choice' ? 'rss' : 'post'
}
