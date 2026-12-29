import onError from '@/lib/on-error'
import {
  fetchSpendingCategoryAttributes,
  fetchTopic,
  getTopicTypeAttributes,
} from '@/lib/api/client/topics'
import { getTopicTypeSlug, type Topic } from '@/types/topics'
import {
  programReferences,
  resolveTypeAttributeNames,
  type SpendingCategoryAttributes,
  type TopicEditState,
  type TypeAttributes,
  typesWithAttributes,
} from './topic-edit-model'

export async function loadTopicEditState(
  id: string,
  fallback: string,
): Promise<Partial<TopicEditState>> {
  try {
    const [topicData, spendingData] = await Promise.all([
      fetchTopic(id),
      fetchSpendingCategoryAttributes(id).catch(() => null),
    ])
    if (!topicData) return { loading: false, topic: null }
    return {
      ...(await loadTypeAttributes(id, topicData)),
      isForeignTransaction:
        (spendingData as SpendingCategoryAttributes | null)?.is_foreign_transaction ?? false,
      loadError: null,
      loading: false,
      spendingFrequency:
        (spendingData as SpendingCategoryAttributes | null)?.default_spending_frequency ?? '',
      topic: topicData,
      topicTypeValue: topicData.topic_type ?? '',
      typeSaving: false,
    }
  } catch (err) {
    return {
      loadError: onError(err, { display: 'inline', fallback }),
      loading: false,
    }
  }
}

async function loadTypeAttributes(id: string, topic: Topic) {
  const currentType = topic.topic_type
  if (!currentType || !typesWithAttributes.has(currentType))
    return { typeAttributes: null, typeAttributeNames: {} }
  try {
    const attributes = await getTopicTypeAttributes<TypeAttributes>(
      id,
      getTopicTypeSlug(currentType),
    )
    const typeAttributes = { ...attributes, ...programReferences(topic) }
    return {
      typeAttributes,
      typeAttributeNames: await resolveTypeAttributeNames(
        typeAttributes,
        async topicId => (await fetchTopic(topicId))?.name,
      ),
    }
  } catch {
    return { typeAttributes: null, typeAttributeNames: {} }
  }
}
