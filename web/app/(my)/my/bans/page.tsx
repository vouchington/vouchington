import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyBans } from '@/lib/api/server'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { MyBansClient } from './my-bans-client'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata('extracted.bans.page.myBans_7f1d40d7')

export default async function MyBansPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) redirect('/login')

  const data = await getMyBans()

  return (
    <div
      className='space-y-6'
      data-pw='my-bans-page'
    >
      <SettingsPageHeader
        title={t('extracted.bans.page.myBans_7f1d40d7')}
        description={t('extracted.bans.page.activeCommunityBansOnYourAccount_3d4e5f6a')}
      />
      <MyBansClient initialData={data} />
    </div>
  )
}
