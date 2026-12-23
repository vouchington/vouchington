export const dynamic = 'force-dynamic'

import { ApiKeysManager } from '@/components/my/api-keys-manager'
import { FreshProofProvider } from '@/components/my/fresh-proof-provider'
import { OAuthAppsManager } from '@/components/my/oauth-apps-manager'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getMyApiKeys, getMyOAuthApps, getScopeCatalog } from '@/lib/api/server'

export const generateMetadata = translatedNoIndexMetadata('extracted.apiKeys.page.apiKeys_c08f17eb')

export default async function ApiKeysPage() {
  const [t, apiKeys, scopeCatalog, oauthApps] = await Promise.all([
    getTranslations(),
    getMyApiKeys(),
    getScopeCatalog(),
    getMyOAuthApps(),
  ])
  return (
    <div className='space-y-6'>
      <SettingsPageHeader
        title={t('extracted.apiKeys.page.apiKeys_c08f17eb')}
        description={t('extracted.apiKeys.page.manageYourApiKeysForAccessing_1b2c3d4e')}
      />
      <FreshProofProvider>
        <ApiKeysManager
          initialData={apiKeys}
          scopeCatalog={scopeCatalog}
        />
      </FreshProofProvider>
      <OAuthAppsManager
        initialData={oauthApps}
        scopeCatalog={scopeCatalog}
      />
    </div>
  )
}
