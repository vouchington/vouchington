export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { ImportExportPage } from '@/components/my/import-export/import-export-page'
import { getTranslations } from '@/lib/i18n/get-translations'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.importExport.page.importExportChannels_8ab0e50a',
)

export default async function ChannelsImportExportPage() {
  const t = await getTranslations()
  return (
    <ImportExportPage
      title={t('extracted.importExport.page.importExportChannels_8ab0e50a')}
      description={t('extracted.importExport.page.importOrExportYourFollowedYoutube_4c13167e')}
      feedType='video'
    />
  )
}
