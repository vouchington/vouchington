export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getMyLists } from '@/lib/api/server/lists'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { CreateListButton } from '@/components/lists/create-list-button'
import { MyLists } from '@/components/lists/my-lists'
import { getTranslations } from '@/lib/i18n/get-translations'

export const generateMetadata = translatedNoIndexMetadata('extracted.lists.page.myLists_94de1d96')

export default async function MyListsPage() {
  const [t] = await Promise.all([getTranslations(), requireCurrentUser()])
  const data = await getMyLists()
  const lists = Object.fromEntries(
    Object.values(data.lists).map(
      ({ id, name, description, provenance, staff_provenance: staffProvenance }) => [
        id,
        { id, name, description, provenance, staff_provenance: staffProvenance },
      ],
    ),
  )
  return (
    <div
      className='space-y-6'
      data-pw='my-lists-page'
    >
      <SettingsPageHeader
        title={t('extracted.lists.page.myLists_94de1d96')}
        description={t('extracted.lists.page.manageYourCuratedLists_1a2b3c4d')}
      />
      <CreateListButton />
      <MyLists initialData={{ results: data.results, page_info: data.page_info, lists }} />
    </div>
  )
}
