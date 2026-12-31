'use client'

import { clientApi } from './instance'
import type { BookmarkResponseBody, BookmarksResponseBody } from '@/types/api-responses'
import { authRecoveryFetch } from './auth-recovery-fetch'

const inflightBookmarkGets = new Map<string, Promise<BookmarksResponseBody>>()

export function getEntityBookmarks(
  entityType: string,
  entityId: string,
): Promise<BookmarksResponseBody> {
  const key = `${entityType}:${entityId}`
  const existing = inflightBookmarkGets.get(key)
  if (existing) return existing

  const promise = clientApi
    .get<BookmarksResponseBody>(
      `/api/v1/bookmarks/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`,
    )
    .finally(() => {
      inflightBookmarkGets.delete(key)
    })
  inflightBookmarkGets.set(key, promise)
  return promise
}

export async function bookmarkEntity(
  entityType: string,
  entityId: string,
  predicate: string,
  viewerId?: string,
): Promise<BookmarkResponseBody> {
  const path = `/api/v1/bookmarks/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/${encodeURIComponent(predicate)}`
  if (!viewerId) return clientApi.put<BookmarkResponseBody>(path)
  return clientApi.put<BookmarkResponseBody>(path, undefined, {
    headers: { 'X-Expected-Viewer-Id': viewerId },
  })
}

export async function unbookmarkEntity(
  entityType: string,
  entityId: string,
  predicate: string,
  viewerId?: string,
): Promise<void> {
  await clientApi.delete(
    `/api/v1/bookmarks/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/${encodeURIComponent(predicate)}`,
    viewerId === undefined ? undefined : { headers: { 'X-Expected-Viewer-Id': viewerId } },
  )
}

export class PartialReadBatchError extends Error {
  readonly savedIds: string[]

  constructor(savedIds: string[], cause: unknown) {
    super('Only some read bookmarks were saved', { cause })
    this.savedIds = savedIds
  }
}

export async function markRssItemsRead(ids: string[], viewerId: string): Promise<string[]> {
  const saved: string[] = []
  let limit = ids.length
  let offset = 0
  try {
    while (offset < ids.length) {
      const chunk = ids.slice(offset, offset + limit)
      // oxlint-disable-next-line no-await-in-loop -- each response determines the next offset and allowed size.
      const result = await putReadBatch(chunk, viewerId)
      if ('limit' in result) {
        limit = result.limit
        continue
      }
      saved.push(...result.entity_ids)
      offset += chunk.length
    }
  } catch (err) {
    if (saved.length) throw new PartialReadBatchError(saved, err)
    throw err
  }
  return saved
}

async function putReadBatch(
  ids: string[],
  viewerId: string,
): Promise<{ limit: number } | { entity_ids: string[] }> {
  const response = await authRecoveryFetch('/api/v1/bookmarks/batch', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Expected-Viewer-Id': viewerId },
    body: JSON.stringify({ entity_type: 'rss_feed_item', predicate: 'read', entity_ids: ids }),
    keepalive: true,
  })
  if (response.status === 422) {
    const limit = Number(response.headers.get('X-Bookmark-Batch-Limit'))
    if (Number.isInteger(limit) && limit > 0 && limit < ids.length) return { limit }
  }
  if (!response.ok) throw new Error(`Read bookmark batch failed (${response.status})`)
  return response.json() as Promise<{ entity_ids: string[] }>
}
