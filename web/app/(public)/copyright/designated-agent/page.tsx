import type { Metadata } from 'next'
import { createPageMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { CopyrightBreadcrumbs } from '@/components/copyright/copyright-breadcrumbs'

export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createPageMetadata({
    title: t('copyright.pageTitle.designatedAgent'),
    path: '/copyright/designated-agent',
  })
}

export default async function DesignatedAgentPage() {
  const t = await getTranslations()
  return (
    <div className='max-w-3xl space-y-4'>
      <CopyrightBreadcrumbs title={t('copyright.pageTitle.designatedAgent')} />
      <AdminPageHeader title='Designated agent status' />
      <p>{t('shared.pages.copyright.noAgent')}</p>
      <p>
        This page will be updated only after registration and a monitored contact channel are
        active.
      </p>
    </div>
  )
}
