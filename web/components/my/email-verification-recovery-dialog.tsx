'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { AddEmailForm } from './email-manager/add-email-form'
import { isRejectedVerificationCode } from './email-manager/is-rejected-code'
import { VerifyEmailForm } from './email-manager/verify-email-form'
import { requestMyEmailAddressVerification, verifyMyEmailAddress } from '@/lib/api/client'
import onError from '@/lib/on-error'
import { MfaReauthDialog } from './mfa-reauth-dialog'
import { useFreshAuthentication } from './use-fresh-authentication'

export function EmailVerificationRecoveryDialog({
  open,
  onOpenChange,
  onVerified,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onVerified: () => void
}) {
  const t = useTranslations()
  const [step, setStep] = useState<'add' | 'verify'>('add')
  const [email, setEmail] = useState('')
  const [pendingEmail, setPendingEmail] = useState('')
  const [token, setToken] = useState('')
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)
  const codeInputRef = useRef<HTMLInputElement>(null)
  const authentication = useFreshAuthentication()

  function close() {
    onOpenChange(false)
  }

  async function requestVerification(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    try {
      const proof = await authentication.requestAuthentication()
      if (!proof) return
      const result = await requestMyEmailAddressVerification(email, proof)
      setPendingEmail(result.email_address)
      setStep('verify')
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.emailManager.failedToSendVerificationCode_6401f8f4'),
        tags: { form: 'email-recovery-add' },
      })
    } finally {
      setLoading(false)
    }
  }

  async function verify(value: string) {
    if (submitting.current) return
    submitting.current = true
    setLoading(true)
    try {
      const proof = await authentication.requestAuthentication()
      if (!proof) return
      await verifyMyEmailAddress(pendingEmail, value, proof)
      onVerified()
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.emailManager.invalidOrExpiredVerificationCode_9b5b98fe'),
        tags: { form: 'email-recovery-verify' },
      })
      if (isRejectedVerificationCode(err)) {
        setToken('')
        // The submit button is disabled without a code, so it cannot keep the focus.
        codeInputRef.current?.focus({ preventScroll: true })
      }
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('shared.emailNeeded.title')}</DialogTitle>
            <DialogDescription>{t('shared.emailNeeded.body')}</DialogDescription>
          </DialogHeader>
          {step === 'add' ? (
            <AddEmailForm
              loading={loading}
              newEmail={email}
              onCancel={close}
              onRequestVerification={requestVerification}
              setNewEmail={setEmail}
            />
          ) : (
            <VerifyEmailForm
              inputRef={codeInputRef}
              loading={loading}
              pendingEmail={pendingEmail}
              submitting={submitting}
              token={token}
              onCancel={close}
              onSubmit={event => {
                event.preventDefault()
                void verify(token)
              }}
              setToken={setToken}
              submitVerify={value => {
                void verify(value)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <MfaReauthDialog {...authentication.dialogProps} />
    </>
  )
}
