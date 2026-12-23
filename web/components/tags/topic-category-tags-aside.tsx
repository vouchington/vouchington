import { renderOptionalSection } from '@/components/shared/stream-section'
import { projectTopicTagPreview } from '@/lib/api/merge-entity-relations'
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
  return renderOptionalSection(
    getTopicRelationPreview(topicApiId(topic), 'category'),
    'topic-category-tags',
    response => {
      const { relations, electionVotes, continuingPage } = projectTopicTagPreview(response)
      if (!continuingPage && relations.length === 0 && !isAuthenticated) return null

      return (
        <TopicCategoryTagsAsideView
          continuingPage={continuingPage}
          electionVotes={electionVotes}
          isAuthenticated={isAuthenticated}
          relations={relations}
          topic={topic}
        />
      )
    },
  )
}
