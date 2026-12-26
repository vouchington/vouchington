export const dynamic = 'force-dynamic'

import { previewCommunityInvite } from '@/lib/api/server/community-invite'
import { redirect, notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { InviteRedemption } from '@/components/communities/invite-redemption'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { PageWithAside } from '@/components/page-with-aside'

interface PageProps {
  params: Promise<{ code: string }>
}

export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.joinCommunity')

export default async function InviteRedemptionPage({ params }: PageProps) {
  const { code } = await params
  const currentUser = await getCurrentUser()

  if (!currentUser) {
    redirect(`/login?next=/communities/invite/${code}`)
  }

  const { name } = await previewCommunityInvite(code)
  if (code.startsWith('id-') && !name) notFound()

  return (
    <PageWithAside showFooter={false}>
      <div className='max-w-md py-6'>
        <InviteRedemption
          code={code}
          communityName={name}
        />
      </div>
    </PageWithAside>
  )
}
