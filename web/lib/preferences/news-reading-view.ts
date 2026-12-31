export const NEWS_READING_VIEW_KEY = 'news-reading-view'
export const INLINE_READING_QUERY = 'reading'

export function isInlineNewsReading(params: Record<string, string | string[] | undefined>) {
  return params[INLINE_READING_QUERY] === 'inline'
}
