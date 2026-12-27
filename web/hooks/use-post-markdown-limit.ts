'use client'

import { codePointLength } from '@ts-shared/utils/validation-core'
import { useContentLimits } from './use-content-limits'

/**
 * The most characters this post or comment text may have, or undefined when no limit applies.
 * Pass the text as it will be sent. Saved text sent back unchanged is exempt, as on the server.
 */
export function usePostMarkdownLimit(
  markdown: string,
  savedMarkdown?: string,
): { max: number | undefined; isTooLong: boolean } {
  const configuredMax = useContentLimits()?.post_markdown_max_length
  const max = markdown === savedMarkdown ? undefined : configuredMax
  return { max, isTooLong: max !== undefined && codePointLength(markdown) > max }
}
