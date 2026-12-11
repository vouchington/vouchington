import { getTopicByAnyCachedBatch } from '@services/entity-fetch'
import type { Topic } from '@services/topics/types'

/** One topic reference. A single reference is a list of one. */
export async function resolveTopic(reference: string): Promise<Topic | null> {
  const [topic] = await resolveTopics([reference])
  return topic ?? null
}

/**
 * Topic references in input order: an id, slug, merged-source slug, alias or name, through the
 * by-any topic cache, which follows merges. A repeat resolves with no query. A blank value names
 * nothing.
 */
export async function resolveTopics(references: readonly string[]): Promise<Array<Topic | null>> {
  const lookups = references.flatMap((reference, order) => {
    const key = reference.trim().toLowerCase()
    return key ? [{ key, order }] : []
  })
  if (lookups.length === 0) return references.map(() => null)
  const topics = await getTopicByAnyCachedBatch(lookups.map(lookup => lookup.key))
  const topicsByOrder = new Map(lookups.map(({ order }, index) => [order, topics[index] ?? null]))
  return references.map((_reference, order) => topicsByOrder.get(order) ?? null)
}

/**
 * Search filters that name topics. One statement for every value. Null means one reference
 * names no topic, so the search is empty the way an unknown id is.
 */
export async function resolvedTopicFilters(filters: {
  topic?: string
  topics?: string[]
  review_topic?: string
  experience_topic?: string
  category_topic?: string
  category_topics?: string[]
  similar_topic_id?: string
}): Promise<typeof filters | null> {
  const singles = [
    filters.topic,
    filters.review_topic,
    filters.experience_topic,
    filters.category_topic,
    filters.similar_topic_id,
  ]
  const values = [
    ...singles.filter((value): value is string => value !== undefined),
    ...(filters.topics ?? []),
    ...(filters.category_topics ?? []),
  ]
  if (values.length === 0) return filters
  const topics = await resolveTopics(values)
  if (topics.some(topic => !topic)) return null
  let index = 0
  const take = (value: string | undefined) =>
    value === undefined ? undefined : topics[index++]!.id
  const takeList = (value: string[] | undefined) => value?.map(() => topics[index++]!.id)
  return {
    topic: take(filters.topic),
    review_topic: take(filters.review_topic),
    experience_topic: take(filters.experience_topic),
    category_topic: take(filters.category_topic),
    similar_topic_id: take(filters.similar_topic_id),
    topics: takeList(filters.topics),
    category_topics: takeList(filters.category_topics),
  }
}
