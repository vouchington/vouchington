import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { notFound } from 'next/navigation'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getComplaintNotice } from '@/lib/copyright/participant-notice-access'
import { CopyrightEuComplaintForm } from '@/components/copyright/copyright-eu-complaint-form'
import { PageWithAside } from '@/components/page-with-aside'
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
  if (!(await getComplaintNotice(id))) return {}
  const t = await getTranslations()
  return createNoIndexMetadata(t('copyright.pageTitle.complaint'))
}

export default async function CopyrightComplaintPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const [t, { id }] = await Promise.all([getTranslations(), params])
  if (!(await getComplaintNotice(id))) notFound()
  return (
    <PageWithAside>
      <div className='max-w-2xl space-y-4'>
        <CopyrightBreadcrumbs
          title={t('copyright.pageTitle.complaint')}
          noticeId={id}
        />
        <AdminPageHeader title='Copyright decision complaint' />
        <CopyrightEuComplaintForm noticeId={id} />
      </div>
    </PageWithAside>
  )
}
