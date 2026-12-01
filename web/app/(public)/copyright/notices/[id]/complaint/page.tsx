import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { notFound } from 'next/navigation'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getCopyrightParticipantNoticeServer } from '@/lib/api/server/copyright-notices'
import { CopyrightEuComplaintForm } from '@/components/copyright/copyright-eu-complaint-form'
import { PageWithAside } from '@/components/page-with-aside'
import { AdminPageHeader } from '@/components/admin/admin-page-header'

export const dynamic = 'force-dynamic'

// A viewer who gets a 404 must not see this page's title.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const notice = await getCopyrightParticipantNoticeServer(id)
  if (!notice || notice.jurisdiction !== 'eu_dsa' || !notice.eu.complaint.can_submit) return {}
  return createNoIndexMetadata('Copyright decision complaint')
}

export default async function CopyrightComplaintPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireCurrentUser()
  const { id } = await params
  const notice = await getCopyrightParticipantNoticeServer(id)
  if (!notice || notice.jurisdiction !== 'eu_dsa' || !notice.eu.complaint.can_submit) notFound()
  return (
    <PageWithAside>
      <div className='max-w-2xl space-y-4'>
        <AdminPageHeader title='Copyright decision complaint' />
        <CopyrightEuComplaintForm noticeId={id} />
      </div>
    </PageWithAside>
  )
}
