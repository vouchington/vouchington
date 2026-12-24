'use client'

import { RelationPages, type RelationListProps } from './relation-pages'
import type { HostnamesListResponseBody } from '@/types/api-responses'
import { RelationManagementAction } from './relation-management-action'
import { RelationRow } from './relation-row'
import { HostnameListItem } from '@/components/domains/hostname-list-item'

export function UserHostnameRelationList({
  relationAction,
  ...props
}: RelationListProps<HostnamesListResponseBody>) {
  return (
    <RelationPages {...props}>
      {(hostnames, remove) => (
        <div className='space-y-4'>
          {hostnames.map(hostname => (
            <RelationRow
              key={hostname.id}
              id={hostname.id}
            >
              <HostnameListItem hostname={hostname} />
              {relationAction ? (
                <div className='mt-2'>
                  <RelationManagementAction
                    entityId={hostname.id}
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
