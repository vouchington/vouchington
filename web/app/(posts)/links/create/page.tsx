import { requestLoginHref } from '@/lib/auth/request-login-href'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyContributionStatus } from '@/lib/api/server'
import { SubmitLinkForm } from '@/components/posts/submit-link-form'
import { ContributionGatedCta } from '@/components/posts/contribution-gated-cta'
import { getContributionTimeMs, isContributionGated } from '@/components/posts/contribution-status'
import { getContributionWaitSeconds } from '@/lib/api/contribution-limit-message'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { PageWithAside } from '@/components/page-with-aside'
import { PostsDiscoveryAside } from '@/components/asides/posts-discovery-aside'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.create.page.submitALink_633b60d7',
)

export default async function CreateLinkPage() {
  const [t, user] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!user) redirect(await requestLoginHref())

  const contributionData = await getMyContributionStatus({}).catch(() => null)
  const isGated = isContributionGated(contributionData)
  const contributionWaitSeconds = getContributionWaitSeconds(
    contributionData,
    getContributionTimeMs(),
  )

  return (
    <PageWithAside
      aside={<PostsDiscoveryAside showContributionWaits />}
      showFooter={false}
    >
      <div className='max-w-2xl space-y-4'>
        <PathBreadcrumbs title={t('extracted.create.page.submitALink_633b60d7')} />
        <h1 className='text-2xl font-bold'>{t('extracted.create.page.submitALink_633b60d7')}</h1>
        {isGated ? (
          <ContributionGatedCta
            status={contributionData.contribution_status}
            admission={contributionData.admission}
            canUpgrade={contributionData.can_upgrade}
            waitSeconds={contributionWaitSeconds}
            actionNoun={t('shared.contributionActionSubmitLink')}
          />
        ) : (
          <SubmitLinkForm />
        )}
      </div>
    </PageWithAside>
  )
}
