import { renderOptionalSection } from '@/components/shared/stream-section'
import { projectTopicTagPreview } from '@/lib/api/merge-entity-relations'
import { getTopicRelationPreview } from '@/lib/api/server'
import { topicApiId } from '@/lib/links/entity-href'
import { getPublisherTypes } from '@/lib/api/server/topics'
import type { Topic } from '@/types/topics'
import { TopicPublisherTypesAsideView } from './topic-publisher-types-aside-view'

interface TopicPublisherTypesAsideProps {
  topic: Topic
  isAuthenticated: boolean
}

async function getPublisherTypeOptions(isAuthenticated: boolean) {
  if (!isAuthenticated) return undefined
  try {
    return (await getPublisherTypes()).publisher_types
  } catch {
    return undefined
  }
}

export async function TopicPublisherTypesAside({
  topic,
  isAuthenticated,
}: TopicPublisherTypesAsideProps) {
  if (topic.topic_type !== 'rss_feed') return null

  return renderOptionalSection(
    getTopicRelationPreview(topicApiId(topic), 'publisher_type'),
    'topic-publisher-types',
    async response => {
      const { relations, electionVotes, continuingPage } = projectTopicTagPreview(response)
      if (!continuingPage && relations.length === 0 && !isAuthenticated) return null

      return (
        <TopicPublisherTypesAsideView
          continuingPage={continuingPage}
          electionVotes={electionVotes}
          enumOptions={await getPublisherTypeOptions(isAuthenticated)}
          isAuthenticated={isAuthenticated}
          relations={relations}
          topic={topic}
        />
      )
    },
  )
}
