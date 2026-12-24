import { EmptyState } from '@/components/shared/empty-state'
import { TopicCard } from '@/components/topics/topic-card'
import type { Topic } from '@/types/topics'
import {
  RelationManagementAction,
  type RelationManagementActionConfig,
} from './relation-management-action'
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
          className='space-y-2'
        >
          <TopicCard
            topic={topic}
            hideBookmarkActions={!!relationAction}
          />
          {relationAction ? (
            <RelationManagementAction
              entityId={topic.id}
              config={relationAction}
              onRemoved={onRemoved}
            />
          ) : null}
        </RelationRow>
      ))}
    </div>
  )
}
