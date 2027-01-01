import { requestLoginHref } from '@/lib/auth/request-login-href'
import { notFound, redirect } from 'next/navigation'
import { toBuiltInExperienceTemplateKey } from '@ts-shared/experiences/template-labels'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import {
  getMyFinancialProfile,
  getMyExperienceSubjects,
  getMyContributionStatus,
  getPost,
  getTopic,
} from '@/lib/api/server'
import { PostForm } from '@/components/posts/post-form'
import { ContributionGatedCta } from '@/components/posts/contribution-gated-cta'
import { getContributionTimeMs, isContributionGated } from '@/components/posts/contribution-status'
import { getContributionWaitSeconds } from '@/lib/api/contribution-limit-message'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { PageWithAside } from '@/components/page-with-aside'
import { PostsDiscoveryAside } from '@/components/asides/posts-discovery-aside'
import { toExperienceTopic } from '@/components/posts/post-form/initial-state'
import { getEligibleCommunityPostOptions } from '@/components/posts/post-form/community-options'
import { isPlatformAccount } from '@/lib/auth/account-type'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.navbar.writeDialog.newExperience_e87814dd',
)

interface CreateExperiencePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function CreateExperiencePage({ searchParams }: CreateExperiencePageProps) {
  const params = await searchParams
  const topicId = typeof params.topic_id === 'string' ? params.topic_id : undefined
  const initialExperienceTemplateKey = toBuiltInExperienceTemplateKey(params.template) ?? undefined
  const followUpId = typeof params.follow_up_to === 'string' ? params.follow_up_to : undefined
  const requestedCommunitySlug = typeof params.community === 'string' ? params.community : undefined

  const user = await getCurrentUser()
  if (!user) redirect(await requestLoginHref())

  const followUpPromise = followUpId ? getPost(followUpId) : Promise.resolve(null)
  const [t, profileResult, subjectsData, contributionData, topicData, communityData, followUpData] =
    await Promise.all([
      getTranslations(),
      followUpPromise.then(anchor => {
        const subject = anchor?.experience_subject
        if (followUpId && (!anchor?.post.can_add_experience_follow_up || !subject)) notFound()
        // The API refuses this read until the member allows access.
        if (subject?.awaiting_financial_access) return { data: null, failed: false }
        return getMyFinancialProfile(
          subject && !subject.is_self ? { subjectIndividualId: subject.individual_id } : undefined,
        )
          .then(data => ({ data, failed: false }))
          .catch(() => ({ data: null, failed: true }))
      }),
      followUpId
        ? undefined
        : getMyExperienceSubjects()
            .then(page => page.results)
            .catch(() => []),
      getMyContributionStatus({ action: 'experience' }).catch(() => null),
      topicId ? getTopic(topicId).catch(() => null) : Promise.resolve(null),
      getEligibleCommunityPostOptions('experience', requestedCommunitySlug),
      followUpPromise,
    ])
  const followUp = followUpData?.post

  const isOfficial = isPlatformAccount(user)
  const isGated = isContributionGated(contributionData)
  const contributionWaitSeconds = getContributionWaitSeconds(
    contributionData,
    getContributionTimeMs(),
  )

  const initialExperienceTopic = topicData ? toExperienceTopic(topicData.topic) : undefined

  const title = followUp
    ? t('shared.experienceSeries.addFollowUp')
    : t('extracted.create.page.newExperience_e87814dd')

  return (
    <PageWithAside
      aside={<PostsDiscoveryAside showContributionWaits />}
      showFooter={false}
    >
      <div className='max-w-2xl space-y-4'>
        <PathBreadcrumbs title={title} />
        <h1
          className='text-2xl font-bold'
          data-pw='new-experience-heading'
        >
          {title}
        </h1>
        {isOfficial ? (
          <p
            className='text-sm text-muted-foreground'
            data-pw='official-account-experience-gate'
          >
            {t('extracted.create.page.officialAccountsCannotShareCommunityData_2e40c7fd')}
          </p>
        ) : isGated ? (
          <ContributionGatedCta
            status={contributionData.contribution_status}
            admission={contributionData.admission}
            canUpgrade={contributionData.can_upgrade}
            waitSeconds={contributionWaitSeconds}
            actionNoun={t('extracted.create.page.shareAExperience_83c66a78')}
          />
        ) : (
          <PostForm
            key={followUp?.id ?? 'new'}
            postType='experience'
            userFinancialProfile={profileResult.data?.financial_profile ?? null}
            initialFinancialProfileLoadFailed={profileResult.failed}
            currentUserId={user.id}
            currentUserName={user.username ?? undefined}
            experienceSubjectOptions={subjectsData}
            experienceProfileSubject={followUpData?.experience_subject}
            initialExperienceTopic={initialExperienceTopic}
            initialExperienceTemplateKey={initialExperienceTemplateKey}
            experienceFollowUp={
              followUp ? { id: followUp.id, isAnonymous: followUp.is_anonymous } : undefined
            }
            communityOptions={communityData.communityOptions}
            initialCommunitySlug={communityData.initialCommunitySlug}
          />
        )}
      </div>
    </PageWithAside>
  )
}
