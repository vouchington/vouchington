'use client'

import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { mergeRecords } from '@ts-shared/utils/collections'
import type { PostsListResponseBody } from '@/types/api-responses'
import type { RelationManagementActionConfig } from './relation-management-action'
import { RelationPages } from './relation-pages'
import { UserPostRelationList } from './user-post-relation-list'

interface PaginatedUserPostRelationListProps {
  data: PostsListResponseBody
  endpoint: string
  emptyTitle: string
  emptyDescription: string
  relationAction?: RelationManagementActionConfig
}

export function PaginatedUserPostRelationList({
  data,
  endpoint,
  emptyTitle,
  emptyDescription,
  relationAction,
}: PaginatedUserPostRelationListProps) {
  return (
    <RelationPages
      initialData={data}
      endpoint={endpoint}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
    >
      {(posts, remove, pages) => (
        <HackerNewsReferencesProvider
          references={mergeRecords(pages, page => page.post_hacker_news_references ?? {})}
        >
          <UserPostRelationList
            posts={posts}
            relationAction={relationAction}
            onRemoved={remove}
            emptyTitle={emptyTitle}
            emptyDescription={emptyDescription}
          />
        </HackerNewsReferencesProvider>
      )}
    </RelationPages>
  )
}
