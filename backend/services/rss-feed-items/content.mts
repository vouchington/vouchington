import type { RssFeedItemToUpsert } from './types.mts'
import { rssItemText, visibleRssText } from '@modules/utils'
import { createEmbeddingDocumentHash } from '@voucha/types/embedding-content'

export const createRssFeedItemEmbeddingContent = (data: RssFeedItemToUpsert) => {
  const title = visibleRssText(data.title || '')
  const content = rssItemText(data)
  const categories = visibleRssText(data.categories?.join(', ') || '')
  const body = [content, categories].filter(Boolean).join('\n')
  const fullContent = `${title}\n${content}\n${categories}`
  return {
    content: fullContent,
    title,
    body,
    content_sha256: createEmbeddingDocumentHash(body, title),
  }
}
