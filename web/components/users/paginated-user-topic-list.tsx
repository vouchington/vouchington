'use client'

import { RelationPages, type RelationListProps } from './relation-pages'
import type { TopicsListResponseBody } from '@/types/api-responses'
import { UserTopicList } from './user-topic-list'

export function PaginatedUserTopicList({
  relationAction,
  ...props
}: RelationListProps<TopicsListResponseBody>) {
  return (
    <RelationPages {...props}>
      {(topics, remove) => (
        <UserTopicList
          topics={topics}
          emptyTitle={props.emptyTitle}
          emptyDescription={props.emptyDescription}
          relationAction={relationAction}
          onRemoved={remove}
        />
      )}
    </RelationPages>
  )
}
