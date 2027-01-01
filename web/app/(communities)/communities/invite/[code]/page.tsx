export const dynamic = 'force-dynamic'

import { isUUID } from '@ts-shared/utils/validation-core'
import { previewCommunityInvite } from '@/lib/api/server/community-invite'
import { redirect, notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { InviteRedemption } from '@/components/communities/invite-redemption'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { PageWithAside } from '@/components/page-with-aside'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

interface PageProps {
  params: Promise<{ code: string }>
}

export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.joinCommunity')

export default async function InviteRedemptionPage({ params }: PageProps) {
  const { code } = await params
  const byId = code.startsWith('id-')
  if (byId && !isUUID(code.slice(3))) notFound()
  const currentUser = await getCurrentUser()

  if (!currentUser) {
    redirect(`/login?next=/communities/invite/${code}`)
  }

  const [t, preview] = await Promise.all([getTranslations(), previewCommunityInvite(code)])
  if (byId && preview && !preview.name) notFound()

  return (
    <PageWithAside showFooter={false}>
      <div className='max-w-md space-y-4 py-6'>
        <PathBreadcrumbs title={t('shared.pageTitle.joinCommunity')} />
        <InviteRedemption
          code={code}
          communityName={preview?.name}
          previewFailed={byId && preview === null}
        />
      </div>
    </PageWithAside>
  )
}
