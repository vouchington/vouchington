import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getPosterResponseNotice } from '@/lib/copyright/participant-notice-access'
import { CopyrightCounterNoticeForm } from '@/components/copyright/copyright-response-forms'
import { notFound } from 'next/navigation'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { CopyrightBreadcrumbs } from '@/components/copyright/copyright-breadcrumbs'
export const dynamic = 'force-dynamic'

// A viewer who gets a 404 must not see this page's title.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  if (!(await getPosterResponseNotice(id))) return {}
  const t = await getTranslations()
  return createNoIndexMetadata(t('copyright.pageTitle.counterNotice'))
}
export default async function CopyrightCounterNoticePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const [t, { id }] = await Promise.all([getTranslations(), params])
  const notice = await getPosterResponseNotice(id)
  if (!notice) notFound()
  return (
    <div className='max-w-2xl space-y-4'>
      <CopyrightBreadcrumbs
        title={t('copyright.pageTitle.counterNotice')}
        noticeId={id}
      />
      <AdminPageHeader title='Counter-notice' />
      <CopyrightCounterNoticeForm
        noticeId={id}
        targetIds={notice.respondable_target_ids}
      />
    </div>
  )
}
