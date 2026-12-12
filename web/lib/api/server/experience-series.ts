import type { ListResponse } from '@/types/api-responses'
import type { SeriesRelationship } from '../client/experience-series'
import { serverApi } from './instance'

export function getSeriesRelationships() {
  return serverApi.get<ListResponse<SeriesRelationship>>('/api/v1/my/experience-series')
}
