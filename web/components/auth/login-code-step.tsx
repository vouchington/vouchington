'use client'

import { useRef, useEffect, type RefObject, type SyntheticEvent } from 'react'
import {
  LOGIN_CODE_LENGTH,
  LOGIN_CODE_INPUT_PATTERN,
  LOGIN_CODE_PATTERN,
} from '@ts-shared/utils/login-code'
import { Button } from '@/components/ui/button'
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'

interface LoginCodeStepProps {
  active: boolean
  code: string
  email: string
  inputRef?: RefObject<HTMLInputElement | null>
  loading: boolean
  onBack: () => void
  onCodeChange: (value: string) => void
  onResendCode: () => Promise<void>
  resendSecondsLeft: number
  onSubmit: (e: SyntheticEvent) => Promise<void>
  turnstileReady: boolean
}

export function LoginCodeStep({
  active,
  code,
  email,
  inputRef,
  loading,
  onBack,
  onCodeChange,
  onResendCode,
  resendSecondsLeft,
  onSubmit,
  turnstileReady,
}: LoginCodeStepProps) {
  const t = useTranslations()
  const ownInputRef = useRef<HTMLInputElement>(null)
  const otpInputRef = inputRef ?? ownInputRef

  useEffect(() => {
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- focuses the OTP input after the step renders; the input does not exist until then, so the parent's handler cannot focus it
    if (active) {
      otpInputRef.current?.focus({ preventScroll: true })
    }
  }, [active, otpInputRef])

  if (!active) return null

  return (
    <form
      onSubmit={onSubmit}
      className='space-y-4'
      data-pw='login-code-step'
    >
      <p className='text-sm text-muted-foreground'>
        {t('extracted.auth.loginCodeStep.enterTheVerificationCodeSentTo_b53551d7')}{' '}
        <strong>{email}</strong>
      </p>
      <div className='space-y-1'>
        <Label htmlFor='code'>{t('extracted.auth.loginCodeStep.verificationCode_3ee75029')}</Label>
        <InputOTP
          ref={otpInputRef}
          id='code'
          name='verification-code'
          maxLength={LOGIN_CODE_LENGTH}
          value={code}
          readOnly={loading}
          onChange={onCodeChange}
          pattern={LOGIN_CODE_INPUT_PATTERN}
          inputMode='text'
          autoComplete='one-time-code'
          spellCheck={false}
          autoCorrect='off'
          autoCapitalize='characters'
          data-pw='login-verification-code-input'
        >
          {[0, 1].map(group => (
            <span
              key={group}
              className='contents'
            >
              {group === 1 && <InputOTPSeparator />}
              <InputOTPGroup>
                {[0, 1, 2, 3, 4].map(slot => (
                  <InputOTPSlot
                    key={slot}
                    index={group * (LOGIN_CODE_LENGTH / 2) + slot}
                    className='h-9 w-6 sm:h-10 sm:w-8'
                  />
                ))}
              </InputOTPGroup>
            </span>
          ))}
        </InputOTP>
      </div>
      <div className='flex gap-2'>
        <Button
          type='submit'
          className='h-11 flex-1'
          loading={loading}
          disabled={loading || !LOGIN_CODE_PATTERN.test(code)}
          data-pw='login-code-submit-button'
        >
          {loading
            ? t('extracted.admin.topicClaimReview.verifying_2ec1ac7d')
            : t('shared.checkout.logIn')}
        </Button>
        <Button
          type='button'
          variant='outline'
          className='h-11'
          onClick={onBack}
          data-pw='login-code-back-button'
        >
          {t('extracted.auth.loginCodeStep.back_76900f1b')}
        </Button>
      </div>
      <p className='text-center text-xs text-muted-foreground'>
        {t('extracted.auth.loginCodeStep.didnTReceiveACode_dcbabd0d')}{' '}
        <Button
          data-pw='login-code-step-resend-code'
          type='button'
          variant='link'
          size='sm'
          className='h-auto p-0 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground'
          disabled={loading || !turnstileReady || resendSecondsLeft > 0}
          onClick={onResendCode}
        >
          {resendSecondsLeft > 0
            ? t('extracted.emailCodeResend.resendIn', { seconds: resendSecondsLeft })
            : t('extracted.auth.loginCodeStep.resendCode_b9745740')}
        </Button>
      </p>
    </form>
  )
}
