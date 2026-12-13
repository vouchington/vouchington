import { extractMarkdownHashtags } from '@jongleberry/vurst-markdown'
import { normalizeHashtag, type NormalizedHashtag } from '@ts-shared/utils'

/** Keep the same normalization and storage limits as titles and explicit categories. */
export async function getMarkdownHashtags(text: string): Promise<NormalizedHashtag[]> {
  if (!text) return []
  const tags = await extractMarkdownHashtags(Buffer.from(text))
  const normalized: NormalizedHashtag[] = []
  for (const token of tags) {
    const hashtag = normalizeHashtag(token)
    if (hashtag) normalized.push(hashtag)
  }
  return normalized
}
