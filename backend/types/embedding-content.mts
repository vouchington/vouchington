import { createHash } from 'node:crypto'

/** Full unsampled document identity: title/body boundaries must survive cache hashing. */
export function createEmbeddingDocumentHash(body: string, title?: string): Buffer {
  return createHash('sha256')
    .update(JSON.stringify([(title || 'none').toWellFormed(), body.toWellFormed()]))
    .digest()
}

export const EMBEDDING_QUERY_PREFIX = 'task: search result | query: '

// The literal Vertex prefix cannot start a JSON [title, body] document identity.
export function createEmbeddingQueryHash(normalized: string): Buffer {
  return createHash('sha256')
    .update(EMBEDDING_QUERY_PREFIX)
    .update(normalized.toWellFormed())
    .digest()
}
