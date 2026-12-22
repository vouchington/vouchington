'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { useFreshAuthentication } from './use-fresh-authentication'
import { MfaReauthDialog } from './mfa-reauth-dialog'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { OAuthLoginButton } from '@/components/auth/oauth-login-button'
import { ProviderIcon } from '@/components/auth/oauth-provider-icons'
import { connectOAuthAccount, disconnectOAuthAccount } from '@/lib/api/client'
import { tokenToBody } from '@/lib/auth/oauth-token-body'
import onError from '@/lib/on-error/on-error'
import type { OAuthLoginToken } from '@/lib/auth/oauth-login-token'
import type { OAuthAccountInfo, OAuthProvider } from '@/types/user'

const providerLabels: Record<OAuthProvider, string> = {
  facebook: 'Facebook',
  apple: 'Apple',
  google: 'Google',
  x: 'X',
  linkedin: 'LinkedIn',
  microsoft: 'Microsoft',
  github: 'GitHub',
}

interface Props {
  provider: OAuthProvider
  initialAccount: OAuthAccountInfo | null
  providerConfigured?: boolean
  brokerEnabled?: boolean
  separator?: boolean
}

export function OAuthConnection({
  provider,
  initialAccount,
  providerConfigured = true,
  brokerEnabled = false,
  separator,
}: Props) {
  const t = useTranslations()
  const authentication = useFreshAuthentication()
  const [account, setAccount] = useState(initialAccount)
  const [loading, setLoading] = useState(false)
  const label = providerLabels[provider]

  async function handleConnect(token: OAuthLoginToken) {
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    try {
      const body = tokenToBody(token)
      const response = await connectOAuthAccount<{ oauth_account: OAuthAccountInfo }>(provider, {
        ...body,
        re_auth_token: reAuthToken,
      })
      setAccount(response.oauth_account)
      toast.success(`${label} account connected`)
    } catch (err) {
      /* c8 ignore next 3 -- error path requires injecting an OAuth connect failure */
      onError(err, { fallback: t('shared.requestError.connect', { label }) })
    }
  }

  async function handleDisconnect() {
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    setLoading(true)
    try {
      await disconnectOAuthAccount(provider, reAuthToken)
      setAccount(null)
      toast.success(`${label} account disconnected`)
    } catch (err) {
      /* c8 ignore next 3 -- error path requires injecting an OAuth disconnect failure */
      onError(err, { fallback: t('shared.requestError.disconnect', { label }) })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      hidden={!account && !providerConfigured}
      className='space-y-4'
    >
      <MfaReauthDialog {...authentication.dialogProps} />
      {separator && <Separator />}
      <h2
        className='flex items-center gap-2 text-lg font-semibold'
        // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
        data-pw={`oauth-connection-${provider}-heading`}
      >
        <ProviderIcon provider={provider} />
        {label}
      </h2>

      {account ? (
        <div className='flex items-center gap-3 rounded-md border p-4'>
          <div className='flex-1'>
            {account.name && <p className='text-sm font-medium'>{account.name}</p>}
            {account.email_address && (
              <p className='text-sm text-muted-foreground'>{account.email_address}</p>
            )}
          </div>
          <Button
            data-pw='oauth-connection-disconnect'
            variant='outline'
            size='sm'
            onClick={handleDisconnect}
            loading={loading}
            disabled={loading}
          >
            {loading ? 'Disconnecting...' : 'Disconnect'}
          </Button>
        </div>
      ) : providerConfigured ? (
        <OAuthLoginButton
          provider={provider}
          onToken={handleConnect}
          broker={
            brokerEnabled
              ? {
                  purpose: 'connect',
                  returnTo: '/my/identity#social',
                  requestReAuth: authentication.requestAuthentication,
                }
              : undefined
          }
        />
      ) : null}
    </div>
  )
}
