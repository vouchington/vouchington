'use client'

import { RelationPages, type RelationListProps } from './relation-pages'
import type { UrlsListResponseBody } from '@/types/api-responses'
import { RelationManagementAction } from './relation-management-action'
import Link from 'next/link'
import { Card } from '@/components/ui/card'
import { domainHref, urlHref } from '@/lib/links/entity-href'

export function UserUrlRelationList({
  relationAction,
  ...props
}: RelationListProps<UrlsListResponseBody>) {
  return (
    <RelationPages {...props}>
      {(urls, remove) => (
        <div className='space-y-4'>
          {urls.map(url => (
            <Card
              key={url.id}
              className='space-y-3 p-4'
            >
              <Link
                href={urlHref(url)}
                className='block min-h-6 break-words font-medium hover:underline'
                prefetch={false}
              >
                {url.url}
              </Link>
              {url.hostname ? (
                <Link
                  href={domainHref(url.hostname)}
                  className='block min-h-6 text-sm text-muted-foreground hover:underline'
                  prefetch={false}
                >
                  {url.hostname.hostname}
                </Link>
              ) : null}
              {relationAction ? (
                <RelationManagementAction
                  entityId={url.id}
                  config={relationAction}
                  onRemoved={remove}
                />
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </RelationPages>
  )
}
