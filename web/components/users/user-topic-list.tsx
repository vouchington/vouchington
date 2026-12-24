import { EmptyState } from '@/components/shared/empty-state'
import { TopicCard } from '@/components/topics/topic-card'
import type { Topic } from '@/types/topics'
import type { RelationManagementActionConfig } from './relation-management-action'
import { RelationRow } from './relation-row'

export function UserTopicList({
  topics,
  emptyTitle,
  emptyDescription,
  relationAction,
  onRemoved,
}: {
  topics: Topic[]
  emptyTitle: string
  emptyDescription: string
  onRemoved?: (id: string) => void
  relationAction?: RelationManagementActionConfig
}) {
  if (topics.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
      />
    )
  }

  return (
    <div className='space-y-4'>
      {topics.map(topic => (
        <RelationRow
          key={topic.id}
          id={topic.id}
          relationAction={relationAction}
          onRemoved={onRemoved}
        >
          <TopicCard
            topic={topic}
            hideBookmarkActions={!!relationAction}
          />
        </RelationRow>
      ))}
    </div>
  )
}
