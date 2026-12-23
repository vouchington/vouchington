'use client'

import { LOGIN_CODE_PATTERN } from '@ts-shared/utils/login-code'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { verifyReAuthEmail, verifyReAuthTotp } from '@/lib/api/client'
import onError from '@/lib/on-error/on-error'
import type { MfaStatus } from '@/types/user'
import { MethodSelector } from './mfa-reauth-dialog/method-selector'
import { availableReAuthMethods, type ReauthMethod } from './mfa-reauth-dialog/methods'
import { EmailVerificationPane, TotpVerificationPane } from './mfa-reauth-dialog/verification-panes'
import { useReAuthMethods } from './mfa-reauth-dialog/use-reauth-methods'
import { useReAuthEmailSend } from './mfa-reauth-dialog/use-reauth-email-send'
import { ReAuthDiscoveryStatus } from './mfa-reauth-dialog/discovery-status'
import { AlternativeReAuthPane } from './mfa-reauth-dialog/alternative-pane'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  open: boolean
  mfaStatus: MfaStatus
  /** Names the change being confirmed, when it is not a change to how the member signs in. */
  description?: string
  onVerified: (reAuthToken: string, proofTtlSeconds?: number) => void
  onClose: () => void
}

export function MfaReauthDialog({ open, mfaStatus, description, onVerified, onClose }: Props) {
  const t = useTranslations()
  const defaultMethod: ReauthMethod = mfaStatus.totp_count > 0 ? 'totp' : 'email'
  const [method, setMethod] = useState<ReauthMethod>(defaultMethod)
  const [totpCode, setTotpCode] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [emailSent, setEmailSent] = useState(false)
  const [sentToEmail, setSentToEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const {
    resendSecondsLeft,
    sendEmail: handleSendEmail,
    releaseCooldown,
  } = useReAuthEmailSend({
    setLoading,
    onRecentlySent: () => setEmailSent(true),
    onSent: emailAddress => {
      setEmailCode('')
      setSentToEmail(emailAddress)
      setEmailSent(true)
    },
  })
  const discovery = useReAuthMethods(open)
  const methods = discovery.methods ? availableReAuthMethods(discovery.methods) : []
  const activeMethod = methods.includes(method) ? method : methods[0]
  const proofTtlSeconds = discovery.methods?.proof_ttl_seconds

  function handleClose() {
    setMethod(defaultMethod)
    setTotpCode('')
    setEmailCode('')
    setEmailSent(false)
    setSentToEmail('')
    setLoading(false)
    onClose()
  }

  function handleVerified(token: string) {
    onVerified(token, proofTtlSeconds)
    handleClose()
  }

  async function handleTotpVerify(code: string) {
    if (code.length < 6) return
    setLoading(true)
    try {
      const result = await verifyReAuthTotp<{ re_auth_token: string }>(code)
      onVerified(result.re_auth_token, proofTtlSeconds)
      handleClose()
    } catch (err) {
      /* c8 ignore next 3 -- error path requires injecting a TOTP verify failure */
      onError(err, { fallback: t('extracted.my.totpManager.failedToVerifyCode_eff1b93c') })
      setTotpCode('')
    } finally {
      setLoading(false)
    }
  }

  async function handleEmailVerify(code: string) {
    if (!LOGIN_CODE_PATTERN.test(code)) return
    setLoading(true)
    try {
      const result = await verifyReAuthEmail<{ re_auth_token: string }>(code)
      releaseCooldown()
      onVerified(result.re_auth_token, proofTtlSeconds)
      handleClose()
    } catch (err) {
      /* c8 ignore next 3 -- error path requires injecting an email verify failure */
      onError(err, { fallback: t('extracted.my.totpManager.failedToVerifyCode_eff1b93c') })
      setEmailCode('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={isOpen => !isOpen && handleClose()}
    >
      <DialogContent data-pw='mfa-reauth-dialog'>
        <DialogHeader>
          <DialogTitle data-pw='mfa-reauth-dialog-title'>
            {t('extracted.my.mfaReauthDialog.reAuthenticate_3887afa4')}
          </DialogTitle>
          <DialogDescription data-pw='mfa-reauth-dialog-description'>
            {description ??
              t('extracted.my.mfaReauthDialog.verifyYourIdentityToRemoveYour_e7d1fbdb')}
          </DialogDescription>
        </DialogHeader>

        <div className='space-y-4'>
          <ReAuthDiscoveryStatus
            discovery={discovery}
            hasMethods={methods.length > 0}
          />
          <AlternativeReAuthPane
            method={activeMethod}
            loading={loading}
            setLoading={setLoading}
            onVerified={handleVerified}
          />
          {methods.length > 1 && (
            <MethodSelector
              loading={loading}
              method={activeMethod}
              methods={methods}
              setEmailCode={setEmailCode}
              setEmailSent={setEmailSent}
              setMethod={setMethod}
              setSentToEmail={setSentToEmail}
            />
          )}

          {activeMethod === 'totp' && (
            <TotpVerificationPane
              loading={loading}
              totpCode={totpCode}
              handleTotpVerify={handleTotpVerify}
              setTotpCode={setTotpCode}
            />
          )}

          {activeMethod === 'email' && (
            <EmailVerificationPane
              emailCode={emailCode}
              emailSent={emailSent || resendSecondsLeft > 0}
              loading={loading}
              resendSecondsLeft={resendSecondsLeft}
              sentToEmail={sentToEmail}
              handleEmailVerify={handleEmailVerify}
              handleSendEmail={handleSendEmail}
              setEmailCode={setEmailCode}
            />
          )}
        </div>

        <DialogFooter>
          <Button
            variant='outline'
            onClick={handleClose}
            disabled={loading}
            data-pw='mfa-reauth-dialog-cancel-button'
          >
            {t('extracted.my.mfaReauthDialog.cancel_19766ed6')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
