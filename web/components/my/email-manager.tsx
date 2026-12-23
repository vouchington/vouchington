'use client'

import { useRef, useState } from 'react'
import { useFreshAuthentication } from './use-fresh-authentication'
import { MfaReauthDialog } from './mfa-reauth-dialog'
import { toast } from 'sonner'
import onError, { onSuccess } from '@/lib/on-error'
import { Button } from '@/components/ui/button'
import { requestMyEmailAddressVerification, verifyMyEmailAddress } from '@/lib/api/client'
import type { EmailAddress } from '@/types/user'
import type { ListResponse } from '@/types/api-responses'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { useEmailAddressActions } from './email-manager/use-email-address-actions'
import { useEmailAddressPagination } from './email-manager/use-email-address-pagination'
import { AddEmailForm } from './email-manager/add-email-form'
import { EmailList } from './email-manager/email-list'
import { VerifyEmailForm } from './email-manager/verify-email-form'
import { useRemovalFocus } from '@/hooks/use-removal-focus'
import { useRowFocus } from '@/hooks/use-row-focus'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  initialData: ListResponse<EmailAddress>
}

type Step = 'list' | 'add' | 'verify'

export function EmailManager({ initialData }: Props) {
  const t = useTranslations()
  const authentication = useFreshAuthentication()
  const { emails, pagination, resetToFirstPage, removeEmail, restoreEmail } =
    useEmailAddressPagination(initialData)
  const handleLoadMore = pagination.loadMore
  const [step, setStep] = useState<Step>('list')
  const [pendingEmail, setPendingEmail] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [token, setToken] = useState('')
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)
  const { actingOn, handleRemove, handleSetPrimary } = useEmailAddressActions({
    requestAuthentication: authentication.requestAuthentication,
    resetToFirstPage,
    removeEmail,
  })
  const listFocus = useRemovalFocus(actingOn)
  const formFocus = useRowFocus({ editingId: step, confirmingId: null })

  async function handleRequestVerification(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    setLoading(true)
    try {
      const result = await requestMyEmailAddressVerification(newEmail, reAuthToken)
      setPendingEmail(result.email_address)
      setStep('verify')
      toast.info(t('extracted.my.emailManager.verificationCodeSentCheckYourEmail_b2532b31'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.emailManager.failedToSendVerificationCode_6401f8f4'),
        displayMessageByCode: { EMAIL_ADDRESS_LIMIT_REACHED: t('settings.emailLimit') },
        tags: { form: 'my-email-add' },
      })
    } finally {
      setLoading(false)
    }
  }

  async function submitVerify(value: string) {
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    submitting.current = true
    setLoading(true)
    try {
      const data = await verifyMyEmailAddress(pendingEmail, value, reAuthToken)
      resetToFirstPage?.(data)
      restoreEmail(pendingEmail)
      setStep('list')
      setNewEmail('')
      setToken('')
      setPendingEmail('')
      onSuccess(t('extracted.my.emailManager.emailVerified_bdfb1e4f'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.emailManager.invalidOrExpiredVerificationCode_9b5b98fe'),
        displayMessageByCode: { EMAIL_ADDRESS_LIMIT_REACHED: t('settings.emailLimit') },
        tags: { form: 'my-email-verify' },
      })
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  async function handleVerify(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting.current) return
    await submitVerify(token)
  }

  const busy = loading || actingOn !== null
  const listProps = {
    emails,
    loading: busy,
    onRemove: handleRemove,
    onSetPrimary: handleSetPrimary,
  }

  return (
    <div className='space-y-4'>
      <MfaReauthDialog {...authentication.dialogProps} />
      <h2 className='text-lg font-semibold'>
        {t('extracted.my.emailManager.emailAddresses_33f2b751')}
      </h2>

      <div ref={listFocus}>
        <InfiniteScroll
          hasNextPage={pagination.hasNextPage}
          endCursor={pagination.endCursor}
          onLoadMore={handleLoadMore}
          loadingMore={pagination.loadingMore}
          fetchError={pagination.fetchError}
          clearError={pagination.clearError}
          resetKey={pagination.resetKey}
          itemCount={emails.length}
          emptyState={<EmailList {...listProps} />}
        >
          <EmailList {...listProps} />
        </InfiniteScroll>
      </div>

      <div ref={formFocus}>
        <div data-focus-row={step}>
          {step === 'list' && (
            <Button
              data-pw='email-manager-add-email-address'
              variant='outline'
              onClick={() => setStep('add')}
            >
              {t('extracted.my.emailManager.addEmailAddress_b4ddcc80')}
            </Button>
          )}

          {step === 'add' && (
            <AddEmailForm
              loading={busy}
              newEmail={newEmail}
              onCancel={() => {
                setStep('list')
                setNewEmail('')
              }}
              onRequestVerification={handleRequestVerification}
              setNewEmail={setNewEmail}
            />
          )}

          {step === 'verify' && (
            <VerifyEmailForm
              loading={busy}
              pendingEmail={pendingEmail}
              submitting={submitting}
              token={token}
              onCancel={() => {
                setStep('list')
                setToken('')
                setPendingEmail('')
              }}
              onSubmit={handleVerify}
              setToken={setToken}
              submitVerify={submitVerify}
            />
          )}
        </div>
      </div>
    </div>
  )
}
