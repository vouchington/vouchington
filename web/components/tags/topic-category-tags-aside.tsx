import { getTopicRelationPreview } from '@/lib/api/server'
import { topicApiId } from '@/lib/links/entity-href'
import type { Topic } from '@/types/topics'
import { TopicCategoryTagsAsideView } from './topic-category-tags-aside-view'

interface TopicCategoryTagsAsideProps {
  topic: Topic
  isAuthenticated: boolean
}

export async function TopicCategoryTagsAside({
  topic,
  isAuthenticated,
}: TopicCategoryTagsAsideProps) {
  const response = await getTopicRelationPreview(topicApiId(topic), 'category')
  const relations = response.results.flatMap(result => {
    const relation = response.entity_relations[result.id]
    return relation ? [relation] : []
  })
  if (relations.length === 0 && !isAuthenticated) return null

  return (
    <TopicCategoryTagsAsideView
      electionVotes={response.election_votes}
      isAuthenticated={isAuthenticated}
      relations={relations}
      topic={topic}
    />
  )
}
