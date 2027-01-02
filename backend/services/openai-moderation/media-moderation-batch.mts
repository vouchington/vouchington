import { getImagesWorkLimit } from '@services/images/work-limits'

export function moderationRequests(texts: string[], frames: string[]) {
  const limit = getImagesWorkLimit('media_moderation_request_chars')
  const parts: Array<{ texts: string[]; urls: string[] }> = []
  let current: string[] = []
  let size = 0
  for (const text of texts) {
    for (let offset = 0; offset < text.length; offset += limit) {
      const piece = text.slice(offset, offset + limit)
      if (current.length > 0 && size + piece.length > limit) {
        parts.push({ texts: current, urls: [] })
        current = []
        size = 0
      }
      current.push(piece)
      size += piece.length
    }
  }
  if (current.length > 0) parts.push({ texts: current, urls: [] })
  for (const frame of frames) parts.push({ texts: [], urls: [frame] })
  return parts
}
