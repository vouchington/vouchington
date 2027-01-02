import { getImagesWorkLimit } from '@services/images/work-limits'

export function moderationRequests(texts: string[], urls: string[]) {
  const limit = getImagesWorkLimit('media_moderation_request_chars')
  const parts: Array<{ texts: string[]; urls: string[] }> = []
  let current: string[] = []
  let size = 0
  for (const text of texts) {
    if (current.length > 0 && size + text.length > limit) {
      parts.push({ texts: current, urls: [] })
      current = []
      size = 0
    }
    current.push(text)
    size += text.length
  }
  if (current.length > 0) parts.push({ texts: current, urls: [] })
  for (const url of urls) parts.push({ texts: [], urls: [url] })
  return parts
}
