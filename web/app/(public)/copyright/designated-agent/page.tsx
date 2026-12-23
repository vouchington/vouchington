import type { Metadata } from 'next'
import { createPageMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { AdminPageHeader } from '@/components/admin/admin-page-header'

export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createPageMetadata({
    title: t('copyright.pageTitle.designatedAgent'),
    path: '/copyright/designated-agent',
  })
}

export default function DesignatedAgentPage() {
  return (
    <div className='max-w-3xl space-y-4'>
      <AdminPageHeader title='Designated agent status' />
      <p>
        Vouchington has not yet registered a US Copyright Office designated agent or published an
        active designated-agent contact. Do not send a statutory DMCA notice to an unpublished
        address.
      </p>
      <p>
        This page will be updated only after registration and a monitored contact channel are
        active.
      </p>
    </div>
  )
}
