import { requestLoginHref } from '@/lib/auth/request-login-href'
import { notFound, permanentRedirect, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTopicRecommendation } from '@/lib/api/server/topic-recommendations'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { TopicRecommendationForm } from '@/components/topic-recommendations/topic-recommendation-form'
import { PageWithAside } from '@/components/page-with-aside'
import { getTranslations } from '@/lib/i18n/get-translations'
import { topicRecommendationHref } from '@/lib/links/entity-href'
import { isUUID } from '@ts-shared/utils/validation-core'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.edit.page.editTopicRecommendation_8b5d2924',
)

export default async function EditTopicRecommendationPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) redirect(await requestLoginHref())

  const { slug } = await params
  const data = await getTopicRecommendation(slug)
  if (
    !data?.post ||
    data.post.post_type !== 'topic_recommendation' ||
    !data.post.topic_recommendation
  ) {
    notFound()
  }

  const canEdit =
    currentUser.roles.includes('administrator') || data.post.created_by_id === currentUser.id
  if (!canEdit || data.post.topic_recommendation.status !== 'pending') {
    redirect('/topic-recommendations')
  }
  if (isUUID(slug)) {
    if (!data.post.slug) notFound()
    permanentRedirect(topicRecommendationHref(data.post.slug, '/edit'))
  }

  return (
    <PageWithAside showFooter={false}>
      <div className='max-w-4xl space-y-4'>
        <PathBreadcrumbs
          title={t('extracted.edit.page.editTopicRecommendation_8b5d2924')}
          parents={[
            {
              nameKey: 'extracted.topicRecommendations.page.newTopicRecommendations_a28b10d9',
              path: '/topic-recommendations',
            },
          ]}
        />
        <div>
          <h1 className='text-3xl font-semibold tracking-tight'>
            {t('extracted.edit.page.editTopicRecommendation_8b5d2924')}
          </h1>
          <p className='mt-2 text-sm text-muted-foreground'>
            {t('extracted.edit.page.updateTheProposalWhileItIs_c8d77b56')}
          </p>
        </div>
        <TopicRecommendationForm recommendation={data.post} />
      </div>
    </PageWithAside>
  )
}
