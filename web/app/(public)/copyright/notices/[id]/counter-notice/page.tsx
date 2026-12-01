import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getCopyrightParticipantNoticeServer } from '@/lib/api/server/copyright-notices'
import { CopyrightCounterNoticeForm } from '@/components/copyright/copyright-response-forms'
import { notFound } from 'next/navigation'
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
  if (
    !notice ||
    notice.jurisdiction !== 'us_dmca' ||
    notice.viewer_role !== 'poster' ||
    notice.respondable_target_ids.length === 0
  )
    return {}
  return createNoIndexMetadata('Counter-notice')
}
export default async function CopyrightCounterNoticePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireCurrentUser()
  const { id } = await params
  const notice = await getCopyrightParticipantNoticeServer(id)
  if (
    !notice ||
    notice.jurisdiction !== 'us_dmca' ||
    notice.viewer_role !== 'poster' ||
    notice.respondable_target_ids.length === 0
  )
    notFound()
  return (
    <div className='max-w-2xl space-y-4'>
      <AdminPageHeader title='Counter-notice' />
      <CopyrightCounterNoticeForm
        noticeId={id}
        targetIds={notice.respondable_target_ids}
      />
    </div>
  )
}
