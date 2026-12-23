'use client'

import { useState } from 'react'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { useRowFocus } from '@/hooks/use-row-focus'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListResponse } from '@/types/api-responses'
import type { OAuthApp } from '@/types/oauth-apps'
import type { ScopeCatalogResponse } from '@/types/scopes'
import { ClientSecretAlert } from './oauth-apps-manager/client-secret-alert'
import { OAuthAppRow } from './oauth-apps-manager/oauth-app-row'
import { RegisterOAuthAppForm } from './oauth-apps-manager/register-oauth-app-form'
import { useOAuthAppsManager } from './oauth-apps-manager/use-oauth-apps-manager'

interface OAuthAppsManagerProps {
  initialData: ListResponse<OAuthApp>
  scopeCatalog: ScopeCatalogResponse
}

export function OAuthAppsManager({ initialData, scopeCatalog }: OAuthAppsManagerProps) {
  const t = useTranslations()
  const auth = useOptionalAuth()
  const isAdmin = auth?.currentUser?.roles?.includes('administrator') ?? false
  const isModerationStaff = isAdmin || (auth?.currentUser?.roles?.includes('moderator') ?? false)
  const manager = useOAuthAppsManager(initialData)
  const { pagination } = manager
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const listFocus = useRowFocus<HTMLElement>({
    editingId: null,
    confirmingId: null,
    acting: revokingId ? { rowId: revokingId, selector: 'button:not(:disabled)' } : null,
  })

  async function handleRevoke(id: string) {
    setRevokingId(id)
    await manager.handleRevoke(id)
    setRevokingId(null)
  }

  return (
    <section
      ref={listFocus}
      className='space-y-4'
      aria-labelledby='oauth-apps-heading'
      data-pw='oauth-apps-section'
    >
      <div className='space-y-1'>
        <h2
          id='oauth-apps-heading'
          className='text-lg font-semibold'
        >
          {t('extracted.my.oauthAppsManager.oauthApps_afff11a4')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {t('extracted.my.oauthAppsManager.registerAnAppToLetPeople_37b438b2')}
        </p>
      </div>
      {manager.issuedSecrets.map(secret => (
        <ClientSecretAlert
          key={secret.clientSecret}
          clientId={secret.clientId}
          clientSecret={secret.clientSecret}
          onDismiss={() => manager.handleDismissIssuedSecret(secret.appId)}
        />
      ))}
      <InfiniteScroll
        hasNextPage={pagination.hasNextPage}
        endCursor={pagination.endCursor}
        onLoadMore={manager.handleLoadMore}
        loadingMore={pagination.loadingMore}
        fetchError={pagination.fetchError}
        clearError={pagination.clearError}
        resetKey={pagination.resetKey}
        itemCount={manager.apps.length}
        emptyState={
          <p
            data-focus-fallback
            tabIndex={-1}
            className='text-sm text-muted-foreground'
          >
            {t('extracted.my.oauthAppsManager.youHaveNotRegisteredAnyOauth_40be670b')}
          </p>
        }
      >
        <ul className='space-y-3'>
          {manager.apps.map(app => (
            <OAuthAppRow
              key={app.id}
              app={app}
              onRevoke={handleRevoke}
              onRotate={manager.handleRotate}
              onUpdate={manager.handleUpdate}
            />
          ))}
        </ul>
      </InfiniteScroll>
      <RegisterOAuthAppForm
        isAdmin={isAdmin}
        isModerationStaff={isModerationStaff}
        scopeCatalog={scopeCatalog}
        onRegister={manager.handleRegister}
      />
    </section>
  )
}
