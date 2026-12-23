export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { NewsPreferencesForm } from '@/components/my/news-preferences-form'
import { SettingsPageHeader } from '@/components/my/settings-page-header'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.newsPreferences.page.newsPreferences_fa644b2b',
)
import { getTopics } from '@/lib/api/server/topics'
import { PUBLISHER_TYPE_SLUGS } from '@/lib/publisher-types'
import { getTranslations } from '@/lib/i18n/get-translations'

export default async function NewsPreferencesPage() {
  const [t, publisherTypesResponse] = await Promise.all([
    getTranslations(),
    getTopics({
      searchParams: {
        slugs: PUBLISHER_TYPE_SLUGS.join(','),
        limit: PUBLISHER_TYPE_SLUGS.length,
      },
    }),
  ])
  const publisherTypesBySlug = new Map(
    Object.values(publisherTypesResponse?.topics ?? {}).map(topic => [topic.slug, topic]),
  )
  const publisherTypes = PUBLISHER_TYPE_SLUGS.flatMap(slug => {
    const topic = publisherTypesBySlug.get(slug)
    if (!topic) return []
    return [
      {
        id: topic.id,
        slug: topic.slug,
        name: topic.name,
        isMuted: publisherTypesResponse.bookmarks?.[topic.id]?.mute === true,
      },
    ]
  })

  return (
    <div className='space-y-6'>
      <SettingsPageHeader
        title={t('extracted.newsPreferences.page.newsPreferences_fa644b2b')}
        description={t(
          'extracted.newsPreferences.page.controlWhichTypesOfPublishersAppear_15573e13',
        )}
      />
      <NewsPreferencesForm publisherTypes={publisherTypes} />
    </div>
  )
}
