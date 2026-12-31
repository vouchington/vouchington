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
): Promise<BookmarkResponseBody> {
  return clientApi.put<BookmarkResponseBody>(
    `/api/v1/bookmarks/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/${encodeURIComponent(predicate)}`,
  )
}

export async function unbookmarkEntity(
  entityType: string,
  entityId: string,
  predicate: string,
): Promise<void> {
  await clientApi.delete(
    `/api/v1/bookmarks/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/${encodeURIComponent(predicate)}`,
  )
}

export async function markRssItemsRead(ids: string[]): Promise<string[]> {
  const response = await authRecoveryFetch('/api/v1/bookmarks/batch', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entity_type: 'rss_feed_item', predicate: 'read', entity_ids: ids }),
    keepalive: true,
  })
  if (!response.ok) throw new Error(`Read bookmark batch failed (${response.status})`)
  const result = (await response.json()) as { entity_ids: string[] }
  return result.entity_ids
}
