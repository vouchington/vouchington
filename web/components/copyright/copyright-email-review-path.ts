import type { CopyrightEmailReviewPath } from '@/types/copyright-notices'

export function isSeparateCopyrightEmailCase(reviewPath: CopyrightEmailReviewPath): boolean {
  return reviewPath === 'initial'
}

export const copyrightEmailReviewPathLabels: Record<CopyrightEmailReviewPath, string> = {
  initial: 'Initial intake',
  matched_thread: 'Matched correspondence',
  unresolved_thread: 'Unresolved reply',
}
