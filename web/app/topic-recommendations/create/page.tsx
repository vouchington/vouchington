import { requestLoginHref } from '@/lib/auth/request-login-href'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyContributionStatus } from '@/lib/api/server'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { TopicRecommendationForm } from '@/components/topic-recommendations/topic-recommendation-form'
import { ContributionGatedCta } from '@/components/posts/contribution-gated-cta'
import { getContributionTimeMs, isContributionGated } from '@/components/posts/contribution-status'
import { getContributionWaitSeconds } from '@/lib/api/contribution-limit-message'
import { PageWithAside } from '@/components/page-with-aside'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.create.page.suggestATopic_65a2fcd5',
)

export default async function CreateTopicRecommendationPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>
}) {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) redirect(await requestLoginHref())

  const [{ type }, contributionData] = await Promise.all([
    searchParams,
    getMyContributionStatus({ action: 'topic_recommendation' }).catch(() => null),
  ])
  const initialType = type === 'referral_program' || type === 'card' ? type : undefined
  const isGated = isContributionGated(contributionData)
  const contributionWaitSeconds = getContributionWaitSeconds(
    contributionData,
    getContributionTimeMs(),
  )

  return (
    <PageWithAside showFooter={false}>
      <div className='max-w-4xl space-y-4'>
        <PathBreadcrumbs
          title={t('extracted.create.page.suggestATopic_65a2fcd5')}
          parents={[
            {
              nameKey: 'extracted.topicRecommendations.page.newTopicRecommendations_a28b10d9',
              path: '/topic-recommendations',
            },
          ]}
        />
        <div>
          <h1
            className='text-3xl font-semibold tracking-tight'
            data-pw='suggest-topic-heading'
          >
            {t('extracted.create.page.suggestATopic_65a2fcd5')}
          </h1>
          {!isGated && (
            <p className='mt-2 text-sm text-muted-foreground'>
              {t('extracted.create.page.proposeANewTopicIncludeSupporting_2c41390f')}
            </p>
          )}
        </div>
        {isGated ? (
          <ContributionGatedCta
            status={contributionData.contribution_status}
            admission={contributionData.admission}
            canUpgrade={contributionData.can_upgrade}
            waitSeconds={contributionWaitSeconds}
            actionNoun={t('shared.contributionActionSuggestTopic')}
          />
        ) : (
          <TopicRecommendationForm initialType={initialType} />
        )}
      </div>
    </PageWithAside>
  )
}
