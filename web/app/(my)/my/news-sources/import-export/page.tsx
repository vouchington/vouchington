export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { ImportExportPage } from '@/components/my/import-export/import-export-page'
import { getTranslations } from '@/lib/i18n/get-translations'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.importExport.page.importExportNewsSources_bf1ec4ca',
)

export default async function NewsSourcesImportExportPage() {
  const t = await getTranslations()
  return (
    <ImportExportPage
      title={t('extracted.importExport.page.importExportNewsSources_bf1ec4ca')}
      description={t('extracted.importExport.page.importOrExportYourFollowedNews_31e9abc8')}
      feedType='article'
    />
  )
}
