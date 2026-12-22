'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffect, useEffectEvent, useState } from 'react'
import { getConfiguredOAuthProviders, type OAuthProvidersResponse } from '@/lib/api/client'
import { isOAuthBrokerProvider } from '@/lib/auth/oauth-broker-provider'
import onError from '@/lib/on-error'
import type { OAuthProvider } from '@/types/user'

export function useConfiguredOAuthProviders(runtimePublicProviders: OAuthProvider[]): {
  providers: OAuthProvider[]
  brokerCapabilities: OAuthProvidersResponse['broker_capabilities']
} {
  const t = useTranslations()
  const [configuration, setConfiguration] = useState<OAuthProvidersResponse>({
    providers: [],
    broker_capabilities: {},
  })

  const loadFailureMessage = useEffectEvent(() =>
    t('extracted.actions.unableToLoadSignInProviders_91534252'),
  )
  useEffect(() => {
    let ignore = false
    getConfiguredOAuthProviders()
      .then(response => {
        if (!ignore) {
          setConfiguration({
            providers: response.providers,
            broker_capabilities: response.broker_capabilities ?? {},
          })
        }
      })
      .catch((err: unknown) => {
        if (!ignore) {
          setConfiguration({ providers: [], broker_capabilities: {} })
          onError(err, {
            fallback: loadFailureMessage(),
            tags: { form: 'auth-login', action: 'load-oauth-providers' },
          })
        }
      })
    return () => {
      ignore = true
    }
  }, [])

  return {
    providers: configuration.providers.filter(
      provider =>
        runtimePublicProviders.includes(provider) ||
        (isOAuthBrokerProvider(provider) &&
          Boolean(configuration.broker_capabilities[provider]?.modes.web)),
    ),
    brokerCapabilities: configuration.broker_capabilities,
  }
}
