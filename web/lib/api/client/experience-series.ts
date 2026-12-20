'use client'
import type { ListResponse } from '@/types/api-responses'
import { clientApi } from './instance'

export interface SeriesRelationship {
  id: string
  title: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
  followed_at: string | null
  subscribed_at: string | null
}

export function loadSeriesRelationships(after: string) {
  return clientApi.get<ListResponse<SeriesRelationship>>('/api/v1/my/experience-series', {
    searchParams: { after },
  })
}

export function removeSeriesRelationship(id: string, predicate: 'follow' | 'subscribe') {
  return clientApi.delete<void>(
    `/api/v1/my/experience-series/${encodeURIComponent(id)}/${predicate}`,
  )
}
