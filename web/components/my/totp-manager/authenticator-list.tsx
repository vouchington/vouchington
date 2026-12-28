'use client'

import { formatUtcDate } from '@ts-shared/utils/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { TotpAuthenticator } from '@/types/user'

interface AuthenticatorListProps {
  authenticators: TotpAuthenticator[]
  confirmingDeleteId: string | null
  loading: boolean
  renameName: string
  renamingId: string | null
  onConfirmRemove: (authenticatorId: string) => void
  onRemoveClick: (authenticatorId: string) => void
  onRename: (authenticatorId: string) => void
  setConfirmingDeleteId: (authenticatorId: string | null) => void
  setRenameName: (name: string) => void
  setRenamingId: (authenticatorId: string | null) => void
}

export function AuthenticatorList({
  authenticators,
  confirmingDeleteId,
  loading,
  renameName,
  renamingId,
  onConfirmRemove,
  onRemoveClick,
  onRename,
  setConfirmingDeleteId,
  setRenameName,
  setRenamingId,
}: AuthenticatorListProps) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  return (
    <ul className='space-y-2'>
      {authenticators.map(authenticator => (
        <li
          key={authenticator.id}
          data-focus-row={authenticator.id}
          className='rounded-md border p-4'
          // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
          data-pw={`totp-authenticator-item-${authenticator.id}`}
        >
          {renamingId === authenticator.id ? (
            <form
              onSubmit={e => {
                e.preventDefault()
                onRename(authenticator.id)
              }}
              className='flex items-center gap-2'
            >
              <Input
                aria-label={t(
                  'extracted.totpManager.authenticatorList.renameAuthenticator_f453ab19',
                )}
                value={renameName}
                onChange={e => setRenameName(e.target.value)}
                placeholder={t(
                  'extracted.totpManager.authenticatorList.authenticatorName_7daff91c',
                )}
                className='h-8 flex-1'
                required
                maxLength={100}
                disabled={loading}
                data-pw='totp-rename-input'
              />
              <Button
                data-pw='totp-rename-save'
                type='submit'
                size='sm'
                loading={loading}
                disabled={loading || !renameName.trim()}
              >
                {t('extracted.totpManager.authenticatorList.save_1509f561')}
              </Button>
              <Button
                data-pw='totp-rename-cancel'
                type='button'
                disabled={loading}
                variant='outline'
                size='sm'
                onClick={() => {
                  setRenamingId(null)
                  setRenameName('')
                }}
              >
                {t('extracted.totpManager.authenticatorList.cancel_19766ed6')}
              </Button>
            </form>
          ) : (
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <div className='min-w-0 space-y-0.5'>
                <span
                  className='block min-w-0 text-sm font-medium wrap-anywhere'
                  data-pw='totp-authenticator-name'
                >
                  {authenticator.name}
                </span>
                <p className='text-xs text-muted-foreground'>
                  {t('extracted.totpManager.authenticatorList.addedDate_e7bbba62', {
                    date: formatUtcDate(authenticator.created_at, uiLocale),
                  })}
                </p>
              </div>
              <div className='flex flex-wrap gap-2'>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => {
                    setRenamingId(authenticator.id)
                    setRenameName(authenticator.name)
                  }}
                  disabled={loading}
                  data-pw='totp-rename-button'
                >
                  {t('extracted.totpManager.authenticatorList.rename_3064d79a')}
                </Button>
                {confirmingDeleteId === authenticator.id ? (
                  <>
                    <Button
                      variant='destructive'
                      size='sm'
                      onClick={() => onConfirmRemove(authenticator.id)}
                      disabled={loading}
                      data-pw='totp-remove-confirm-button'
                      data-focus-confirm
                    >
                      {t('extracted.totpManager.authenticatorList.confirm_eebdd24a')}
                    </Button>
                    <Button
                      data-pw='totp-remove-cancel'
                      variant='outline'
                      size='sm'
                      onClick={() => setConfirmingDeleteId(null)}
                      disabled={loading}
                    >
                      {t('extracted.totpManager.authenticatorList.cancel_19766ed6')}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => onRemoveClick(authenticator.id)}
                    disabled={loading}
                    data-pw='totp-remove-button'
                  >
                    {t('extracted.totpManager.authenticatorList.remove_c3812fc4')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
