'use client'

import { useRef, type RefObject } from 'react'
import { loginWithEmailAddress, sendEmailLoginToken } from '@/lib/api/client'
import { ApiError } from '@vouchington/api-client'
import { toast } from 'sonner'
import type { useResendCooldown } from '@/hooks/use-resend-cooldown'
import { isEmailCodeRecentlySentError } from '@/lib/api/rate-limit-error'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

interface UseLoginCodeActionsParams {
  capturedHpPhone: string
  capturedHpWebsite: string
  codeInputRef: RefObject<HTMLInputElement | null>
  cooldown: ReturnType<typeof useResendCooldown>
  email: string
  handleLoginSuccess: () => void
  handleTurnstileReset: () => void
  setCode: (code: string) => void
  setLoginAttemptId: (id: string) => void
  setLoading: (loading: boolean) => void
  setStep: (step: 'email' | 'code' | 'mfa') => void
  turnstileToken: string | null
  uiLocale: string
}

export function useLoginCodeActions({
  capturedHpPhone,
  capturedHpWebsite,
  codeInputRef,
  cooldown,
  email,
  handleLoginSuccess,
  handleTurnstileReset,
  setCode,
  setLoginAttemptId,
  setLoading,
  setStep,
  turnstileToken,
  uiLocale,
}: UseLoginCodeActionsParams) {
  const t = useTranslations()
  const submitting = useRef(false)
  const resendInFlight = useRef(false)

  const submitCode = async (value: string) => {
    submitting.current = true
    setLoading(true)
    let shouldResetLoading = true
    try {
      const result = await loginWithEmailAddress<{
        mfa_required?: boolean
        login_attempt_id?: string
      }>(email, value, {
        hp_website: capturedHpWebsite,
        hp_phone: capturedHpPhone,
      })
      if (result.mfa_required && result.login_attempt_id) {
        setLoginAttemptId(result.login_attempt_id)
        setStep('mfa')
        shouldResetLoading = true
        return
      }
      shouldResetLoading = false
      handleLoginSuccess()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onError(err, {
          fallback: t('extracted.my.emailManager.invalidOrExpiredVerificationCode_9b5b98fe'),
        })
        // A full field only takes the first character of the next pasted code.
        setCode('')
        // The submit button is disabled without a code, so it cannot keep the focus.
        codeInputRef.current?.focus({ preventScroll: true })
      } else {
        onError(err, {
          fallback: t('extracted.auth.loginForm.unableToConnectPleaseTryAgain_a2f03233'),
        })
      }
    } finally {
      submitting.current = false
      if (shouldResetLoading) {
        setLoading(false)
      }
    }
  }

  const handleResendCode = async () => {
    if (!turnstileToken || resendInFlight.current || cooldown.secondsLeft > 0) return
    resendInFlight.current = true
    setLoading(true)
    try {
      const result = await sendEmailLoginToken(
        email,
        turnstileToken,
        {
          hp_website: capturedHpWebsite,
          hp_phone: capturedHpPhone,
        },
        uiLocale,
      )
      cooldown.startFromResponse(result)
      toast.info(t('extracted.actions.verificationCodeResentToEmail_e679621c', { email }))
      handleTurnstileReset()
    } catch (err) {
      cooldown.startFromError(err)
      if (isEmailCodeRecentlySentError(err)) {
        onSuccess(t('extracted.emailCodeResend.recentlySent'))
      } else {
        onError(err, {
          fallback: t('extracted.auth.loginForm.failedToSendVerificationCode_6401f8f4'),
          tags: { form: 'auth-login' },
        })
      }
      // The CAPTCHA token is single use and was verified before the limiter, so spend it here too.
      handleTurnstileReset()
    } finally {
      resendInFlight.current = false
      setLoading(false)
    }
  }

  return { handleResendCode, submitCode, submitting }
}
