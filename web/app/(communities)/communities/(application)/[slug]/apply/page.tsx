export const dynamic = 'force-dynamic'

import { returnNullForMissingEntity } from '@vouchington/api-client'
import { notFound, redirect } from 'next/navigation'
import { getCommunityDetail, getCommunityApplicationQuestions } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import { ApplicationForm } from '@/components/communities/application-form'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { Button } from '@/components/ui/button'
import { communityHref } from '@/lib/links/entity-href'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  if (!(await getCurrentUser())) return {}
  const data = await getCommunityDetail(slug)
  if (!data) return {}
  const t = await getTranslations()
  return createNoIndexMetadata(
    t('extracted.apply.page.applyToJoinCommunityname_bb70bc63', {
      communityName: 'application' in data ? data.application.name : data.community.name,
    }),
  )
}

export default async function CommunityApplyPage({ params }: PageProps) {
  const { slug } = await params
  const currentUser = await getCurrentUser()

  if (!currentUser) {
    redirect(await requestLoginHref())
  }

  const [t, communityData] = await Promise.all([getTranslations(), getCommunityDetail(slug)])
  if (!communityData) notFound()

  const preview = 'application' in communityData
  const community = preview ? communityData.application : communityData.community
  const membership = preview ? null : communityData.membership
  const hasPendingApplication = !preview && (communityData.has_pending_application ?? false)

  // Already a member
  if (membership && !membership.removed_at) {
    redirect(communityHref({ slug }))
  }

  const path = communityHref({ slug })
  const breadcrumbs = (
    <Breadcrumbs
      items={buildBreadcrumbsForPath(path, {
        isAuthenticated: true,
        userRoles: currentUser.roles,
        tail: [
          { name: community.name, path },
          {
            name: t('extracted.apply.page.applyToJoinCommunityname_bb70bc63', {
              communityName: community.name,
            }),
            path: `${path}/apply`,
          },
        ],
      })}
    />
  )

  // Already has a pending application
  if (hasPendingApplication) {
    return (
      <div className='max-w-xl space-y-4'>
        {breadcrumbs}
        <div>
          <h1 className='text-2xl font-bold'>{community.name}</h1>
          <p className='mt-1 text-muted-foreground'>
            {t('extracted.apply.page.yourApplicationIsPendingReview_baaff07f')}
          </p>
        </div>
        <Button
          size='touchSm'
          variant='outline'
          disabled
          data-pw='apply-page-pending-button'
        >
          {t('extracted.apply.page.applicationPending_07bf3b11')}
        </Button>
      </div>
    )
  }

  const questionsData = await returnNullForMissingEntity(
    getCommunityApplicationQuestions(community.id),
  )
  if (!questionsData) notFound()

  return (
    <div className='max-w-xl space-y-4'>
      {breadcrumbs}
      <div>
        <h1 className='text-2xl font-bold'>
          {t('extracted.apply.page.applyToJoinCommunityname_bb70bc63', {
            communityName: community.name,
          })}
        </h1>
        {preview && community.markdown && (
          <p
            lang=''
            dir='auto'
          >
            {community.markdown}
          </p>
        )}
        <p className='text-sm text-muted-foreground'>
          {t('extracted.apply.page.completeTheFormBelowToSubmit_b8b71ef9')}
        </p>
      </div>
      <ApplicationForm
        communityId={community.id}
        communitySlug={slug}
        questions={questionsData.questions}
      />
    </div>
  )
}
