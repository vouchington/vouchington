import { getTranslations } from '@/lib/i18n/get-translations'
import { EmbeddingCalibration } from '@/components/evals/embedding-calibration'
export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/require-admin'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { getEvalWorkspace } from '@/lib/api/server/evals'
import { EvalWorkspace } from '@/components/evals/workspace'

export default async function AdminEvalsPage() {
  await requireAdmin()
  const initial = await getEvalWorkspace()
  if (!initial) notFound()
  const t = await getTranslations()
  const path = '/admin/evals'
  return (
    <div className='space-y-5'>
      <Breadcrumbs
        items={buildBreadcrumbsForPath(path, {
          isAuthenticated: true,
          intentCrumbOverride: { name: t('evals.admin'), path: '/admin/queues' },
          userRoles: ['administrator'],
          tail: [{ name: t('evals.title'), path }],
        })}
      />
      <AdminPageHeader
        title={t('evals.heading')}
        description={t('evals.description')}
      />
      <EvalWorkspace initial={initial} />
      {initial.enabled && (
        <details className='rounded-md border p-4'>
          <summary className='cursor-pointer font-medium'>{t('evals.embedding')}</summary>
          <EmbeddingCalibration />
        </details>
      )}
    </div>
  )
}
