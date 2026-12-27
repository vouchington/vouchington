import { notFound, permanentRedirect, redirect } from 'next/navigation'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTopic, getTopicClaims } from '@/lib/api/server'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { TopicClaimFlow } from '@/components/topic-claims/topic-claim-flow'
import { topicClaimHref } from '@/lib/links/entity-href'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'
import { isUUID } from '@ts-shared/utils/validation-core'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.topicid.page.claimThisTopic_513ea018',
)

interface Props {
  params: Promise<{ slug: string }>
}

export default async function ClaimTopicPage({ params }: Props) {
  const { slug } = await params
  const currentUser = await getCurrentUser()
  if (!currentUser) redirect(`/login?next=${encodeURIComponent(topicClaimHref(slug))}`)

  if (isUUID(slug)) {
    const topicData = await getTopic(slug)
    if (!topicData) notFound()
    permanentRedirect(topicClaimHref(topicData.topic))
  }

  const [t, existingClaims] = await Promise.all([
    getTranslations(),
    getTopicClaims(slug, false, true, 1),
  ])
  const existingClaim = existingClaims.results[0]

  return (
    <>
      <Breadcrumbs
        items={buildBreadcrumbsForPath(topicClaimHref(slug), {
          isAuthenticated: true,
          tail: [{ name: t('shared.crumb.claimTopic'), path: topicClaimHref(slug) }],
        })}
      />
      <div className='mt-4 max-w-lg space-y-6'>
        <h1 className='text-xl font-semibold'>
          {t('extracted.topicid.page.claimThisTopic_513ea018')}
        </h1>
        {!existingClaim && (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.topicid.page.verifyYourRelationshipToThisTopic_2c72fbba')}
          </p>
        )}
        <TopicClaimFlow
          topicIdOrSlug={slug}
          existingClaim={existingClaim}
        />
      </div>
    </>
  )
}
