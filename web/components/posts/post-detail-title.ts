import { getEffectiveContentLanguage } from '@ts-shared/languages/content-languages'
import type { Post } from '@/types/posts'

export function getPostDetailTitle(post: Post, untitled: string) {
  const trimmedTitle = post.title?.trim()
  const hasAuthoredTitle = Boolean(trimmedTitle)
  const heading = trimmedTitle || untitled
  const contentLanguage = getEffectiveContentLanguage({
    declaredLanguage: post.declared_language,
    detectedLanguage: post.lingua_rs_detected_language,
  })
  return { trimmedTitle, hasAuthoredTitle, heading, contentLanguage }
}
