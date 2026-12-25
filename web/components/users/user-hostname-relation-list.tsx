'use client'

import { RelationPages, type RelationListProps } from './relation-pages'
import type { HostnamesListResponseBody } from '@/types/api-responses'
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
              relationAction={relationAction}
              onRemoved={remove}
            >
              <HostnameListItem hostname={hostname} />
            </RelationRow>
          ))}
        </div>
      )}
    </RelationPages>
  )
}
