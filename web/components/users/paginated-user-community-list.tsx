'use client'

import { RelationPages, type RelationListProps } from './relation-pages'
import type { CommunitiesListResponseBody } from '@/types/api-responses'
import { RelationManagementAction } from './relation-management-action'
import { RelationRow } from './relation-row'
import { CommunityCard } from '@/components/communities/community-card'

export function PaginatedUserCommunityList({
  relationAction,
  ...props
}: RelationListProps<CommunitiesListResponseBody>) {
  return (
    <RelationPages {...props}>
      {(communities, remove) => (
        <div className='space-y-4'>
          {communities.map(community => (
            <RelationRow
              key={community.id}
              id={community.id}
            >
              <CommunityCard
                community={community}
                hideJoinButton
              />
              {relationAction ? (
                <div className='mt-2'>
                  <RelationManagementAction
                    entityId={community.id}
                    config={relationAction}
                    onRemoved={remove}
                  />
                </div>
              ) : null}
            </RelationRow>
          ))}
        </div>
      )}
    </RelationPages>
  )
}
