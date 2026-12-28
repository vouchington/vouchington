'use client'

import { Button } from '@/components/ui/button'
import { ActiveApiKeysList, RevokedApiKeysList } from './api-keys-manager/api-key-lists'
import { CreateApiKeyForm } from './api-keys-manager/create-api-key-form'
import { KeyCreatedAlert } from './api-keys-manager/key-created-alert'
import { useApiKeysManager } from './api-keys-manager/use-api-keys-manager'
import { useRowFocus } from '@vouchington/react-focus'
import { MfaReauthDialog } from './mfa-reauth-dialog'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListResponse } from '@/types/api-responses'
import type { ApiKey } from '@/types/api-keys'
import type { ScopeCatalogResponse } from '@/types/scopes'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'

export function ApiKeysManager({
  initialData,
  scopeCatalog,
}: {
  initialData: ListResponse<ApiKey>
  scopeCatalog: ScopeCatalogResponse
}) {
  const t = useTranslations()
  const {
    keys,
    isAdministrator,
    lifetimeDays,
    setLifetimeDays,
    rotatingIds,
    handleRotate,
    loadError,
    creating,
    setCreating,
    newLabel,
    setNewLabel,
    selection,
    resetSelection,
    submitting,
    newRawKey,
    setNewRawKey,
    copied,
    confirmingRevokeId,
    setConfirmingRevokeId,
    revokingIds,
    handleCreate,
    handleRevoke,
    handleCopy,
    pagination,
    reauthDialogProps,
  } = useApiKeysManager(scopeCatalog, initialData)
  const handleLoadMore = pagination.loadMore
  const rowFocus = useRowFocus({ editingId: null, confirmingId: confirmingRevokeId })
  const createFocus = useRowFocus({ editingId: creating ? 'new' : null, confirmingId: null })

  const activeKeys = keys.filter(k => !k.revoked_at)
  const revokedKeys = keys.filter(k => k.revoked_at)

  return (
    <div
      ref={rowFocus}
      className='space-y-4'
    >
      <MfaReauthDialog
        {...reauthDialogProps}
        description={t('settings.apiKeys.reauthDescription')}
      />
      {newRawKey && (
        <KeyCreatedAlert
          copied={copied}
          rawKey={newRawKey}
          onCopy={handleCopy}
          onDismiss={() => setNewRawKey(null)}
        />
      )}

      <div className='rounded-md border bg-muted/50 p-4'>
        <p
          className='text-sm text-muted-foreground'
          data-pw='api-keys-example-rss'
        >
          {t('extracted.my.apiKeysManager.exampleRssUrlWithApiKey_12d7ee74')}{' '}
          <code className='rounded bg-muted px-1 py-0.5 font-mono text-xs'>
            {t('extracted.my.apiKeysManager.rssPostsTopicsExampleApikeyYour_0742d9e9')}
          </code>
        </p>
      </div>

      <InfiniteScroll
        hasNextPage={pagination.hasNextPage}
        endCursor={pagination.endCursor}
        onLoadMore={handleLoadMore}
        loadingMore={pagination.loadingMore}
        fetchError={pagination.fetchError}
        clearError={pagination.clearError}
        resetKey={pagination.resetKey}
        itemCount={activeKeys.length}
        emptyState={
          !creating && !loadError ? (
            <p className='text-sm text-muted-foreground'>
              {t('extracted.my.apiKeysManager.noActiveApiKeys_de64e83d')}
            </p>
          ) : undefined
        }
      >
        <ActiveApiKeysList
          confirmingRevokeId={confirmingRevokeId}
          keys={activeKeys}
          isAdministrator={isAdministrator}
          rotatingIds={rotatingIds}
          onRotate={handleRotate}
          revokingIds={revokingIds}
          onCancelRevoke={() => setConfirmingRevokeId(null)}
          onConfirmRevoke={handleRevoke}
          onStartRevoke={setConfirmingRevokeId}
        />
      </InfiniteScroll>

      {loadError && (
        <p
          role='alert'
          className='text-sm text-destructive'
        >
          {t('extracted.my.apiKeysManager.failedToLoadApiKeysPlease_27bebc7a')}
        </p>
      )}

      <div ref={createFocus}>
        <div data-focus-row='new'>
          {creating ? (
            <CreateApiKeyForm
              label={newLabel}
              isAdministrator={isAdministrator}
              lifetimeDays={lifetimeDays}
              setLifetimeDays={setLifetimeDays}
              submitting={submitting}
              selection={selection}
              onCancel={() => {
                setCreating(false)
                setNewLabel('')
                resetSelection()
              }}
              onCreate={handleCreate}
              setLabel={setNewLabel}
            />
          ) : (
            <Button
              variant='outline'
              onClick={() => setCreating(true)}
              data-pw='api-keys-create-button'
            >
              {t('extracted.my.apiKeysManager.createApiKey_e133f431')}
            </Button>
          )}
        </div>
      </div>

      <RevokedApiKeysList keys={revokedKeys} />
    </div>
  )
}
