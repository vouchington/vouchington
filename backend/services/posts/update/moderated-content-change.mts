import { isDeepStrictEqual } from 'node:util'
import type { Post, UpdatePostChanges } from '../types.mts'
import { asStoredStructuredData } from '../stored-structured-data.mts'

/**
 * Whether an edit changes content that needs a new clearance decision, compared with the row read
 * under the update's lock. A post's link is not content: it keeps the current decision. The
 * moderation digest covers the title, markdown, AI summary and the structured data's free text. The
 * rest of the structured data and the experience template are published but not in the digest, so
 * any change to them counts too.
 */
export function hasModeratedContentChange(post: Post, changes: UpdatePostChanges): boolean {
  return (
    (changes.title !== undefined && changes.title !== post.title) ||
    (changes.markdown !== undefined && changes.markdown !== post.markdown) ||
    (changes.ai_summary_markdown !== undefined &&
      changes.ai_summary_markdown !== post.ai_summary_markdown) ||
    (changes.structured_data !== undefined &&
      !isDeepStrictEqual(
        asStoredStructuredData(changes.structured_data),
        asStoredStructuredData(post.structured_data),
      )) ||
    (changes.experience_template_key !== undefined &&
      changes.experience_template_key !== post.experience_template_key)
  )
}
