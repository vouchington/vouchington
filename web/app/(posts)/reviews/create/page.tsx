import { requestLoginHref } from '@/lib/auth/request-login-href'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyContributionStatus, getTopic } from '@/lib/api/server'
import { PostForm } from '@/components/posts/post-form'
import { ContributionGatedCta } from '@/components/posts/contribution-gated-cta'
import { getContributionTimeMs, isContributionGated } from '@/components/posts/contribution-status'
import { getContributionWaitSeconds } from '@/lib/api/contribution-limit-message'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { PageWithAside } from '@/components/page-with-aside'
import { PostsDiscoveryAside } from '@/components/asides/posts-discovery-aside'
import { getEligibleCommunityPostOptions } from '@/components/posts/post-form/community-options'
import { isPlatformAccount } from '@/lib/auth/account-type'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.create.page.newReview_629540a6',
)

interface CreateReviewPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function CreateReviewPage({ searchParams }: CreateReviewPageProps) {
  const params = await searchParams
  const topicId = typeof params.topic_id === 'string' ? params.topic_id : undefined
  const requestedCommunitySlug = typeof params.community === 'string' ? params.community : undefined

  const user = await getCurrentUser()
  if (!user) redirect(await requestLoginHref())

  const [t, contributionData, topicData, communityData] = await Promise.all([
    getTranslations(),
    getMyContributionStatus({ action: 'review' }).catch(() => null),
    topicId ? getTopic(topicId).catch(() => null) : Promise.resolve(null),
    getEligibleCommunityPostOptions('review', requestedCommunitySlug),
  ])

  const isOfficial = isPlatformAccount(user)
  const isGated = isContributionGated(contributionData)
  const contributionWaitSeconds = getContributionWaitSeconds(
    contributionData,
    getContributionTimeMs(),
  )

  const topic = topicData?.topic
  const initialReviewTopic = topic?.should_allow_reviews
    ? { id: topic.id, name: topic.name }
    : undefined

  return (
    <PageWithAside
      aside={<PostsDiscoveryAside showContributionWaits />}
      showFooter={false}
    >
      <div className='max-w-2xl space-y-4'>
        <PathBreadcrumbs title={t('extracted.create.page.newReview_629540a6')} />
        <h1
          className='text-2xl font-bold'
          data-pw='new-review-heading'
        >
          {t('extracted.create.page.newReview_629540a6')}
        </h1>
        {isOfficial ? (
          <p
            className='text-sm text-muted-foreground'
            data-pw='official-account-review-gate'
          >
            {t('extracted.create.page.officialAccountsCannotWriteCommunityReviews_a8e258ce')}
          </p>
        ) : isGated ? (
          <ContributionGatedCta
            status={contributionData.contribution_status}
            admission={contributionData.admission}
            canUpgrade={contributionData.can_upgrade}
            waitSeconds={contributionWaitSeconds}
            actionNoun={t('extracted.create.page.writeAReview_c47c72ec')}
          />
        ) : (
          <PostForm
            postType='review'
            isAdmin={user.roles.includes('administrator')}
            initialReviewTopic={initialReviewTopic}
            communityOptions={communityData.communityOptions}
            initialCommunitySlug={communityData.initialCommunitySlug}
          />
        )}
      </div>
    </PageWithAside>
  )
}
