'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import {
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { getDiscoverablePasskeyOptions, verifyDiscoverablePasskey } from '@/lib/api/client'
import { ApiError } from '@vouchington/api-client'
import onError, { onSuccess } from '@/lib/on-error'

interface UsePasskeySignInParams {
  handleLoginSuccess: () => void
  setLoading: (loading: boolean) => void
}

export function usePasskeySignIn({ handleLoginSuccess, setLoading }: UsePasskeySignInParams) {
  const t = useTranslations()
  async function handlePasskeySignIn() {
    setLoading(true)
    let shouldResetLoading = true
    try {
      const { options } = await getDiscoverablePasskeyOptions<{
        options: PublicKeyCredentialRequestOptionsJSON
      }>()
      const authResponse = await startAuthentication({ optionsJSON: options })
      await verifyDiscoverablePasskey(authResponse)
      onSuccess(t('extracted.auth.loginForm.signedIn_ca566c89'))
      // Navigation unmounts the form — do not reset loading after this point
      shouldResetLoading = false
      handleLoginSuccess()
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        onError(err, {
          fallback: t('extracted.actions.passkeySignInWasCancelled_a64fe749'),
          tags: { form: 'auth-login' },
          skipSentry: true,
        })
      } else if (err instanceof ApiError && err.status === 401) {
        onError(err, {
          fallback: t('extracted.actions.passkeySignInFailedPleaseTry_42bb80d1'),
          tags: { form: 'auth-login' },
          skipSentry: true,
        })
      } else {
        onError(err, {
          fallback: t('extracted.actions.unableToSignInWithPasskey_5667876d'),
          tags: { form: 'auth-login' },
        })
      }
    } finally {
      if (shouldResetLoading) {
        setLoading(false)
      }
    }
  }

  return { handlePasskeySignIn }
}
