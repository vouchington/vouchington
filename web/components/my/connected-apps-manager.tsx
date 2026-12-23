'use client'

import { useState } from 'react'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { useRowFocus } from '@/hooks/use-row-focus'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { ApiError } from '@vouchington/api-client'
import { getOAuthGrants, revokeOAuthGrant } from '@/lib/api/client/oauth-grants'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import type { ListResponse } from '@/types/api-responses'
import type { OAuthGrant } from '@/types/oauth-apps'
import { ConnectedAppRow } from './connected-apps-manager/connected-app-row'

export function ConnectedAppsManager({ initialData }: { initialData: ListResponse<OAuthGrant> }) {
  const t = useTranslations()
  const pagination = usePaginatedList(
    initialData,
    '/api/v1/my/oauth-grants',
    {},
    { loadPage: after => getOAuthGrants({ after }) },
  )
  const [revokedIds, setRevokedIds] = useState<ReadonlySet<string>>(() => new Set())
  const grants: OAuthGrant[] = []
  for (const page of pagination.pages) {
    for (const grant of page.results) {
      if (!revokedIds.has(grant.id)) grants.push(grant)
    }
  }
  const handleLoadMore = pagination.loadMore
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const listFocus = useRowFocus({
    editingId: null,
    confirmingId: null,
    acting: revokingId ? { rowId: revokingId, selector: 'button:not(:disabled)' } : null,
  })

  async function handleRevoke(id: string) {
    setRevokingId(id)
    try {
      await revokeOAuthGrant(id)
      setRevokedIds(prev => new Set(prev).add(id))
      onSuccess(t('extracted.my.connectedAppsManager.accessRevoked_42849e0b'))
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setRevokedIds(prev => new Set(prev).add(id))
        return
      }
      onError(err, {
        fallback: t('extracted.my.connectedAppsManager.failedToRevokeAccess_d461cbfc'),
      })
    } finally {
      setRevokingId(null)
    }
  }

  return (
    <div
      ref={listFocus}
      className='space-y-6'
    >
      <InfiniteScroll
        hasNextPage={pagination.hasNextPage}
        endCursor={pagination.endCursor}
        onLoadMore={handleLoadMore}
        loadingMore={pagination.loadingMore}
        fetchError={pagination.fetchError}
        clearError={pagination.clearError}
        resetKey={pagination.resetKey}
        itemCount={grants.length}
        emptyState={
          <p
            data-focus-fallback
            tabIndex={-1}
            className='text-sm text-muted-foreground'
          >
            {t('extracted.my.connectedAppsManager.noAppsHaveAccessToYour_64aaf35e')}
          </p>
        }
      >
        <ul
          className='space-y-3'
          data-pw='connected-apps-list'
        >
          {grants.map(grant => (
            <ConnectedAppRow
              key={grant.id}
              grant={grant}
              onRevoke={handleRevoke}
            />
          ))}
        </ul>
      </InfiniteScroll>
    </div>
  )
}
