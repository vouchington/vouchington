'use client'

import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { OAuthCancelledError } from '@vouchington/utils/oauth-popup'
import type { OAuthLoginToken } from '@/lib/auth/oauth-login-token'
import type { OAuthProvider } from '@/types/user'
import { ProviderIcon } from './oauth-provider-icons'

export interface OAuthButtonProps {
  onToken: (token: OAuthLoginToken) => Promise<void>
  disabled?: boolean
}

interface AuthState {
  isAvailable: boolean
  isLoaded: boolean
}

export function ProviderButton({
  label,
  auth,
  onToken,
  disabled,
  getToken,
  provider,
  buttonClassName,
}: {
  label: string
  auth: AuthState
  getToken: () => Promise<OAuthLoginToken>
  provider: OAuthProvider
  buttonClassName: string
} & OAuthButtonProps) {
  const t = useTranslations()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submittingRef = useRef(false)
  if (!auth.isAvailable) return null

  async function signInWithProvider() {
    if (submittingRef.current) return
    submittingRef.current = true
    setIsSubmitting(true)
    try {
      await onToken(await getToken())
    } catch (err) {
      if (!(err instanceof OAuthCancelledError)) {
        onError(err, { fallback: t('shared.requestError.authentication') })
      }
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const buttonLabel = isSubmitting
    ? t('shared.oauthButton.connecting')
    : t('shared.oauthButton.continueWith', { provider: label })

  return (
    <Button
      type='button'
      variant='outline'
      className={`w-full justify-center gap-3 ${buttonClassName}`}
      onClick={signInWithProvider}
      loading={isSubmitting}
      disabled={!auth.isLoaded || isSubmitting || disabled}
      // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
      data-pw={`oauth-provider-button-${provider}`}
    >
      {!isSubmitting && (
        <span className='shrink-0'>
          <ProviderIcon provider={provider} />
        </span>
      )}
      {buttonLabel}
    </Button>
  )
}
