'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { MfaReauthDialog } from './mfa-reauth-dialog'
import { useFreshAuthentication } from './use-fresh-authentication'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { beginBlueskyAccountLink, disconnectBlueskyAccount } from '@/lib/api/client'
import onError from '@/lib/on-error/on-error'
import { useFeatureFlags } from '@/lib/feature-flags/use-feature-flags'
import type { BlueskyAccountInfo } from '@/types/bluesky-account'

// Mirrors the bluesky_error codes GET /api/v1/auth/bluesky/callback redirects with — see
// backend/api/v1/sessions-authentication/auth-bluesky.mts.
function blueskyErrorMessage(t: ReturnType<typeof useTranslations>, code: string) {
  const messages: Record<string, string> = {
    invalid_request: t('extracted.actions.theBlueskySignInLinkWas_506c00d4'),
    session_expired: t('extracted.actions.yourBlueskySignInSessionExpired_5000dab8'),
    already_linked: t('extracted.actions.thatBlueskyAccountIsAlreadyLinked_286e47e3'),
    account_suspended: t('extracted.actions.yourVouchaAccountIsSuspendedYour_d6328f68'),
    not_logged_in: t('extracted.actions.youWereSignedOutBeforeBluesky_4c2b7f96'),
    session_mismatch: t('extracted.actions.thisBlueskySignInWasStarted_c1e80815'),
    unknown: t('extracted.actions.failedToLinkYourBlueskyAccount_e6c3b2dc'),
  }
  return messages[code] ?? messages.unknown
}

interface Props {
  initialAccount: BlueskyAccountInfo | null
}

export function BlueskyConnection(props: Props) {
  return (
    <Suspense fallback={null}>
      <BlueskyConnectionContent {...props} />
    </Suspense>
  )
}

function BlueskyConnectionContent({ initialAccount }: Props) {
  const t = useTranslations()
  const authentication = useFreshAuthentication()
  const featureFlags = useFeatureFlags()
  const fediverseEnabled = featureFlags.fediverse === true
  const router = useRouter()
  const searchParams = useSearchParams()
  const [account, setAccount] = useState(initialAccount)
  const [handle, setHandle] = useState('')
  const [linking, setLinking] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const callbackHandledRef = useRef(false)

  // The OAuth callback (GET /api/v1/auth/bluesky/callback) is a one-shot redirect with no other
  // way to signal success/failure back to this page — read it once on mount, flash a toast, then
  // strip the params so a refresh doesn't re-fire the toast.
  useEffect(() => {
    if (!fediverseEnabled || callbackHandledRef.current) return
    const linked = searchParams.get('bluesky')
    const error = searchParams.get('bluesky_error')
    if (!linked && !error) return
    callbackHandledRef.current = true

    if (linked === 'linked')
      toast.success(t('extracted.actions.labelAccountConnected_1c8b7910', { label: 'Bluesky' }))
    else if (error) toast.error(blueskyErrorMessage(t, error))

    const params = new URLSearchParams(searchParams.toString())
    params.delete('bluesky')
    params.delete('bluesky_error')
    const query = params.toString()
    router.replace(query ? `?${query}` : window.location.pathname, { scroll: false })
  }, [fediverseEnabled, searchParams, router, t])

  // The flag stops new links. A linked handle is on the public profile, so it can always be removed.
  if (!fediverseEnabled && !account) return null

  async function handleLink(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    setLinking(true)
    try {
      const { redirect_url } = await beginBlueskyAccountLink(handle.trim(), reAuthToken)
      // Defense in depth against an open-redirect-shaped response — mirrors CheckoutButton's
      // Stripe redirect guard (web/components/memberships/checkout-button.tsx).
      if (new URL(redirect_url).protocol !== 'https:') {
        toast.error(t('extracted.actions.blueskySignInRedirectUrlIs_65d1a69d'))
        setLinking(false)
        return
      }
      window.location.assign(redirect_url)
    } catch (err) {
      /* c8 ignore next 3 -- error path requires injecting a Bluesky link-begin failure */
      onError(err, { fallback: t('shared.requestError.bluesky') })
      setLinking(false)
    }
  }

  async function handleDisconnect() {
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    setDisconnecting(true)
    try {
      await disconnectBlueskyAccount(reAuthToken)
      setAccount(null)
      toast.success(t('extracted.actions.labelAccountDisconnected_3aa792a8', { label: 'Bluesky' }))
    } catch (err) {
      /* c8 ignore next 3 -- error path requires injecting a Bluesky disconnect failure */
      onError(err, { fallback: t('shared.requestError.disconnect', { label: 'Bluesky' }) })
    } finally {
      setDisconnecting(false)
    }
  }

  return (
    <div className='space-y-4'>
      <MfaReauthDialog {...authentication.dialogProps} />
      <Separator />
      <h2
        className='text-lg font-semibold'
        data-pw='bluesky-connection-heading'
      >
        Bluesky
      </h2>
      {account ? (
        <div className='flex items-center gap-3 rounded-md border p-4'>
          <div className='min-w-0 flex-1 wrap-anywhere'>
            <p
              className='text-sm font-medium'
              data-pw='bluesky-connection-handle'
            >
              {account.handle ?? account.did}
            </p>
            {account.handle && (
              <p className='text-sm text-muted-foreground'>
                {t('extracted.my.blueskyConnection.shownOnProfile')}
              </p>
            )}
          </div>
          <Button
            variant='outline'
            size='sm'
            onClick={handleDisconnect}
            loading={disconnecting}
            disabled={disconnecting}
            data-pw='bluesky-connection-disconnect-button'
          >
            {disconnecting
              ? t('settings.connections.disconnecting')
              : t('settings.connections.disconnect')}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={handleLink}
          className='space-y-3'
        >
          <fieldset
            disabled={linking}
            className='min-w-0'
          >
            <div className='space-y-1'>
              <Label htmlFor='bluesky-handle'>{t('settings.connections.blueskyHandle')}</Label>
              <Input
                id='bluesky-handle'
                name='bluesky-handle'
                value={handle}
                onChange={e => setHandle(e.target.value)}
                placeholder='you.bsky.social'
                autoComplete='off'
                spellCheck={false}
                autoCapitalize='none'
                required
                data-pw='bluesky-connection-handle-input'
              />
            </div>
          </fieldset>
          <Button
            type='submit'
            loading={linking}
            disabled={linking || !handle.trim()}
            data-pw='bluesky-connection-connect-button'
          >
            {linking ? t('settings.connections.connecting') : t('settings.connections.connect')}
          </Button>
        </form>
      )}
    </div>
  )
}
