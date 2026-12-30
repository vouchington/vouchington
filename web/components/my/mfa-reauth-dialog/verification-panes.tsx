'use client'

import {
  LOGIN_CODE_LENGTH,
  LOGIN_CODE_INPUT_PATTERN,
  LOGIN_CODE_PATTERN,
} from '@ts-shared/utils/login-code'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { SixDigitOtp } from './six-digit-otp'
import { useTranslations } from '@/lib/i18n/use-translations'

interface TotpVerificationPaneProps {
  loading: boolean
  totpCode: string
  handleTotpVerify: (code: string) => void
  setTotpCode: (code: string) => void
}

export function TotpVerificationPane({
  loading,
  totpCode,
  handleTotpVerify,
  setTotpCode,
}: TotpVerificationPaneProps) {
  const t = useTranslations()
  const labelId = useId()

  return (
    <div className='space-y-3'>
      <Label id={labelId}>
        {t('extracted.mfaReauthDialog.verificationPanes.enterThe6DigitCodeFrom_a160dee6')}
      </Label>
      <SixDigitOtp
        code={totpCode}
        labelId={labelId}
        loading={loading}
        setCode={setTotpCode}
        onComplete={handleTotpVerify}
      />
      <Button
        data-pw='verification-panes-totp-verify'
        onClick={() => handleTotpVerify(totpCode)}
        loading={loading}
        disabled={loading || totpCode.length < 6}
      >
        {loading
          ? t('extracted.mfaReauthDialog.verificationPanes.verifying_2ec1ac7d')
          : t('extracted.mfaReauthDialog.verificationPanes.verify_eea2745e')}
      </Button>
    </div>
  )
}

/** Outside the component, so that it stays the same function and runs only when the field appears. */
function focusOnMount(input: HTMLInputElement | null) {
  input?.focus()
}

interface EmailVerificationPaneProps {
  emailCode: string
  emailSent: boolean
  loading: boolean
  resendSecondsLeft: number
  sentToEmail: string
  handleEmailVerify: (code: string) => void
  handleSendEmail: () => void
  setEmailCode: (code: string) => void
}

export function EmailVerificationPane({
  emailCode,
  emailSent,
  loading,
  resendSecondsLeft,
  sentToEmail,
  handleEmailVerify,
  handleSendEmail,
  setEmailCode,
}: EmailVerificationPaneProps) {
  const t = useTranslations()
  const labelId = useId()

  if (!emailSent) {
    return (
      <div className='space-y-3'>
        <p className='text-sm text-muted-foreground'>
          {t('extracted.mfaReauthDialog.verificationPanes.weLlSendAVerificationCode_fc0ed3b9')}
        </p>
        <Button
          data-pw='verification-panes-email-send-code'
          onClick={handleSendEmail}
          loading={loading}
          disabled={loading}
        >
          {loading
            ? t('extracted.mfaReauthDialog.verificationPanes.sending_286a3af7')
            : t('extracted.mfaReauthDialog.verificationPanes.sendCode_66a5b409')}
        </Button>
      </div>
    )
  }

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    // React passes the event on to a form around the dialog, although the page keeps them apart.
    event.stopPropagation()
    if (!loading) handleEmailVerify(emailCode)
  }

  return (
    <form
      className='space-y-3'
      onSubmit={handleSubmit}
    >
      <p className='text-sm text-muted-foreground'>
        {sentToEmail ? (
          <>
            {t('extracted.mfaReauthDialog.verificationPanes.aVerificationCodeWasSentTo_7ff88c72')}{' '}
            <strong>{sentToEmail}</strong>.
          </>
        ) : (
          t('extracted.emailCodeResend.recentlySent')
        )}
      </p>
      <Label id={labelId}>
        {t('extracted.emailManager.verifyEmailForm.verificationCode_3ee75029')}
      </Label>
      <InputOTP
        ref={focusOnMount}
        maxLength={LOGIN_CODE_LENGTH}
        value={emailCode}
        aria-labelledby={labelId}
        onChange={(value: string) => {
          const upper = value.toUpperCase()
          setEmailCode(upper)
          if (LOGIN_CODE_PATTERN.test(upper) && !loading) handleEmailVerify(upper)
        }}
        // A disabled field would lose the focus, so a wrong code could not be typed again.
        readOnly={loading}
        pattern={LOGIN_CODE_INPUT_PATTERN}
        inputMode='text'
        autoComplete='one-time-code'
        autoCapitalize='characters'
      >
        <InputOTPGroup>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(slot => (
            <InputOTPSlot
              key={slot}
              index={slot}
              className='h-9 w-6 sm:h-10 sm:w-8'
            />
          ))}
        </InputOTPGroup>
      </InputOTP>
      <div className='flex gap-2'>
        <Button
          data-pw='verification-panes-email-verify'
          type='submit'
          loading={loading}
          disabled={loading || !LOGIN_CODE_PATTERN.test(emailCode)}
        >
          {loading
            ? t('extracted.mfaReauthDialog.verificationPanes.verifying_2ec1ac7d')
            : t('extracted.mfaReauthDialog.verificationPanes.verify_eea2745e')}
        </Button>
        <Button
          data-pw='verification-panes-email-resend'
          type='button'
          variant='outline'
          onClick={handleSendEmail}
          disabled={loading || resendSecondsLeft > 0}
        >
          {resendSecondsLeft > 0
            ? t('extracted.emailCodeResend.resendIn', { seconds: resendSecondsLeft })
            : t('extracted.mfaReauthDialog.verificationPanes.resend_1f948437')}
        </Button>
      </div>
    </form>
  )
}
