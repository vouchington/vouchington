export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { Separator } from '@/components/ui/separator'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.identity.page.identity_999f23fc',
)
import {
  getAuthSessionsServer,
  getMyEmailAddresses,
  getMyIdentity,
  getPasskeys,
  getTotpAuthenticators,
  getMfaStatus,
} from '@/lib/api/server'
import { ActiveSessionsManager } from '@/components/my/active-sessions-manager'
import { BlueskyConnection } from '@/components/my/bluesky-connection'
import { FediverseFollowing } from '@/components/my/fediverse-following'
import { IdentityForm } from '@/components/my/identity-form'
import { FreshProofProvider } from '@/components/my/fresh-proof-provider'
import { EmailManager } from '@/components/my/email-manager'
import { MfaStatusBanner } from '@/components/my/mfa-status-banner'
import { OAuthConnectionsSection } from '@/components/my/oauth-connections-section'
import { PasskeyManager } from '@/components/my/passkey-manager'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { TotpManager } from '@/components/my/totp-manager'
import { hasOAuthAccount, oauthAccountsOf } from '@/lib/identity/oauth-accounts'
import { getTranslations } from '@/lib/i18n/get-translations'

export default async function IdentityPage() {
  const [t, identityData, emailsData, passkeysData, totpData, mfaStatusData, sessionsData] =
    await Promise.all([
      getTranslations(),
      getMyIdentity(),
      getMyEmailAddresses(),
      getPasskeys(),
      getTotpAuthenticators(),
      getMfaStatus(),
      getAuthSessionsServer(),
    ])
  const { identity } = identityData
  const oauthAccounts = oauthAccountsOf(identity)

  return (
    <FreshProofProvider>
      <div className='space-y-6'>
        <SettingsPageHeader
          title={t('extracted.identity.page.identity_999f23fc')}
          description={t('extracted.identity.page.manageYourUsernameAndProfileImage_4a2c91d7')}
        />

        <IdentityForm
          initialUsername={identity.username}
          initialProfileImageId={identity.profile_image_id}
          initialProfileImagePlacement={identity.profile_image_placement}
          initialUseDisplayNameFrom={identity.use_display_name_from}
          initialFacebookAccount={identity.facebook_account ?? null}
          hasOAuthAccount={hasOAuthAccount(oauthAccounts)}
        />

        <Separator />

        <EmailManager initialData={emailsData} />

        <Separator />

        <MfaStatusBanner mfaStatus={mfaStatusData} />

        <Separator />

        <PasskeyManager
          initialData={passkeysData}
          mfaStatus={mfaStatusData}
        />

        <Separator />

        <TotpManager
          initialData={totpData}
          mfaStatus={mfaStatusData}
        />

        <div id='social' />

        <OAuthConnectionsSection accounts={oauthAccounts} />

        <BlueskyConnection initialAccount={identity.bluesky_account ?? null} />

        <FediverseFollowing
          user={{
            id: identity.id,
            username: identity.username,
            is_fediverse_federation_enabled: identity.is_fediverse_federation_enabled,
          }}
        />

        <Separator />

        <ActiveSessionsManager initialData={sessionsData} />
      </div>
    </FreshProofProvider>
  )
}
