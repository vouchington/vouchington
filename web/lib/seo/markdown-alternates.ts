import { getMarkdownAlternatePath as alternatePath } from '@vouchington/utils/seo-metadata'
import { isExperienceLandingMarkdownPath } from '@ts-shared/route-classification'

const POST_PREFIXES = new Set([
  'article',
  'blog-post',
  'experience',
  'discussion',
  'review',
  'story',
])
const TOPIC_PREFIXES = new Set([
  'card',
  'referral-program',
  'rewards-program',
  'rewards-program-status',
  'spending-category',
  'topic',
])

const MARKDOWN_PREFIXES = new Set([...POST_PREFIXES, ...TOPIC_PREFIXES, 'user'])

export function getMarkdownAlternatePath(path: string): string | null {
  const markdownPath = `/md${path}`
  if (isExperienceLandingMarkdownPath(markdownPath)) return markdownPath
  return alternatePath(path, MARKDOWN_PREFIXES)
}
