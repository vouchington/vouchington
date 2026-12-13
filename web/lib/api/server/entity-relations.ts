import { cache } from 'react'
import { serverApi } from './instance'
import type { EntityRelationsResponse } from '@/lib/api/entity-relations'

interface GetOptions {
  searchParams?: Record<string, string | number | boolean | undefined>
  headers?: Record<string, string>
}

/**
 * Fetch editorial relations, including curated user tags. User-subject social relations
 * (follow, mute, block, save, etc.) must use the bookmarks server helper instead.
 */
export const getEntityRelations = cache(
  async (
    entityType: string,
    entityId: string,
    predicate: string,
    objectType: string,
    options: GetOptions = {},
  ): Promise<EntityRelationsResponse> => {
    return serverApi.get<EntityRelationsResponse>(
      `/api/v1/entity-relations/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/${encodeURIComponent(predicate)}/${encodeURIComponent(objectType)}`,
      options,
    )
  },
)

type TopicRelationSection =
  | 'category'
  | 'related'
  | 'faq'
  | 'landing_page'
  | 'terms_of_service'
  | 'publisher_type'

// One request per resolved topic in this render, shared by all the server asides.
const getTopicRelationPreviews = cache((topicId: string) =>
  serverApi.get<Partial<Record<TopicRelationSection, EntityRelationsResponse>>>(
    `/api/v1/topics/${encodeURIComponent(topicId)}/relation-previews`,
  ),
)

export async function getTopicRelationPreview(
  topicId: string,
  section: TopicRelationSection,
): Promise<EntityRelationsResponse> {
  const response = await getTopicRelationPreviews(topicId)
  const page = response[section]
  if (!page) throw new Error(`Missing topic relation preview for ${section}`)
  return page
}
